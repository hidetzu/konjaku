// 画面の検査を、何本かに分けて同時に流す。時間のほとんどは画面を待つ時間なので、並べても 1 件ずつの秒は延びにくい。
//
// 1 本ごとに、別のプロセス・別の配信・別のブラウザにする。走者や作り物が持つ「いま流している検査」が、ほかの本と混ざらない。
// 分け合うのは、外から取ってきた物の控えだけ。別々に持つと、国土地理院へ同じ物を何度も取りに行く。
// 控えは親が持つ。子は、外へ行く前に親へ聞く（connectLane）。親は子を立て、全部の結果を集める（runLanes・mergeLanes）。
import { fork } from "node:child_process";

// 取りに行ったきり返らない 1 本を、ほかが待つ上限。画面の通信は 30 秒で時間切れになるので、ふつうは、その前に取れなかったと知らせが来る
const HOLD_LIMIT = 35_000;

// 親が持つ控え。同じ物を同時に頼まれたら、1 本だけが取りに行き、ほかはそれを待つ。取れなければ控えず、待っていた次の 1 つが自分で取りに行く。
//   ticket は { lane, id }。何本目の、何番目の頼みか。取りに行く番を、あとから来た古い知らせで動かさないために持つ
export const createSharedShelf = ({ limit = HOLD_LIMIT } = {}) => {
  const box = new Map(), pending = new Map();   // pending は、だれかが取りに行っている物
  let shared = 0;
  const hold = (key, ticket, line) => {
    const timer = setTimeout(() => passOn(key), limit);
    timer.unref?.();
    pending.set(key, { ticket, line, timer });
  };
  const passOn = (key) => {
    const { line, timer } = pending.get(key), next = line.shift();
    clearTimeout(timer);
    pending.delete(key);
    if (!next) return;
    hold(key, next.ticket, line);
    next.answer({ mustFetch: true });
  };
  return {
    /** 控えに在れば { reply }。無ければ { mustFetch: true }（頼んだ側が取りに行き、put か giveUp を必ず呼ぶ）。 */
    ask(key, ticket) {
      if (box.has(key)) { shared++; return Promise.resolve({ reply: box.get(key) }); }
      if (pending.has(key)) return new Promise((answer) => pending.get(key).line.push({ ticket, answer }));
      hold(key, ticket, []);
      return Promise.resolve({ mustFetch: true });
    },
    put(key, reply) {
      box.set(key, reply);
      const held = pending.get(key);
      if (!held) return;
      clearTimeout(held.timer);
      pending.delete(key);
      for (const { answer } of held.line) { shared++; answer({ reply }); }
    },
    giveUp(key, { lane, id }) {
      const holder = pending.get(key)?.ticket;
      if (holder?.lane === lane && holder.id === id) passOn(key);
    },
    /** 終わった本の分を片づける。待っていた頼みを先に外す（居ない相手に、取りに行く番を渡さない）。 */
    dropLane(lane) {
      for (const held of pending.values()) held.line = held.line.filter(({ ticket }) => ticket.lane !== lane);
      for (const [key, { ticket }] of [...pending]) if (ticket.lane === lane) passOn(key);
    },
    stats: () => ({ kept: box.size, shared }),
  };
};

/** 子の側。channel は親とつながったプロセス（ふだんは process）。 */
export const connectLane = (channel) => {
  const asked = new Map();
  let lastId = 0;
  channel.on("message", ({ id, ...answer }) => { asked.get(id)?.(answer); asked.delete(id); });
  return {
    /** 親の控えに在れば、それを返す。無ければ fetchOnce で取りに行き、親へ渡す。取れなければ、そう知らせて、そのまま投げる。 */
    async fetch(key, fetchOnce) {
      const id = ++lastId;
      const { reply, mustFetch } = await new Promise((answer) => { asked.set(id, answer); channel.send({ ask: key, id }); });
      if (!mustFetch) return reply;
      let got;
      try { got = await fetchOnce(); } catch (error) { channel.send({ giveUp: key, id }); throw error; }
      channel.send({ put: key, id, reply: got });
      return got;
    },
    /** 流し終えた結果を渡す。渡し終えるまで待つ（すぐ終わると、届かないことが在る）。 */
    report: (result) => new Promise((sent) => channel.send({ result }, sent)),
  };
};

/** file を count 本、`--lane=1/4` を足して立てる。gap は、始まりをずらす間（ミリ秒）。返すのは、1 本ごとの { lane, code, result } と、控えの様子。result は、渡さずに終わったら null。 */
export const runLanes = async ({ file, args, count, port, gap = 0, start = fork }) => {
  const shelf = createSharedShelf();
  const runOne = async (lane) => {
    if (gap && lane > 1) await new Promise((done) => setTimeout(done, gap * (lane - 1)));
    // 配信は、口を 2 つ続けて使う
    const child = start(file, [...args, `--lane=${lane}/${count}`], { serialization: "advanced", env: { ...process.env, KONJAKU_RENDER_PORT: String(port + (lane - 1) * 2) } });
    let result = null, code = null;
    const answer = (message) => { if (child.connected) child.send(message, () => {}); };   // 送る間ぎわに終わった分は、dropLane が片づける
    child.on("message", async (message) => {
      if ("result" in message) result = message.result;
      else if ("put" in message) shelf.put(message.put, message.reply);
      else if ("giveUp" in message) shelf.giveUp(message.giveUp, { lane, id: message.id });
      else answer({ id: message.id, ...await shelf.ask(message.ask, { lane, id: message.id }) });
    });
    // 終わった知らせは、最後の結果より先に着くことが在る。口が閉じる（全部読み終えた）まで待つ
    const closed = new Promise((done) => child.once("disconnect", done));
    const exited = new Promise((done) => child.once("exit", (number) => { code = number; done(); }));
    const broken = new Promise((done) => child.once("error", done));   // 立てられなかった
    await Promise.race([Promise.all([closed, exited]), broken]);
    shelf.dropLane(lane);
    return { lane, code, result };
  };
  const outcomes = await Promise.all(Array.from({ length: count }, (_, at) => runOne(at + 1)));
  return { outcomes, shelf: shelf.stats() };
};

/** 1 本ごとの結果を 1 つにする。names は流すはずだった検査の名。途中で終わった本、流れなかった検査、2 度流れた検査は、落ちに数え、わけを problems に入れる。 */
export const mergeLanes = ({ outcomes, shelf }, names) => {
  const problems = outcomes.filter(({ result, code }) => !result || (code !== 0 && !result.failed))
    .map(({ lane, code }) => `${lane} 本目が、途中で終わった（終わりの番号 ${code}）`);
  const results = outcomes.map(({ result }) => result).filter(Boolean), sum = (key) => results.reduce((total, one) => total + one[key], 0);
  const finished = results.flatMap((one) => one.finished), known = new Set(finished);
  const skipped = names.filter((name) => !known.has(name));
  if (skipped.length) problems.push(`流れなかった検査が ${skipped.length} 件: ${skipped.slice(0, 5).join(" ／ ")}${skipped.length > 5 ? " ほか" : ""}`);
  if (known.size !== finished.length) problems.push(`2 度流れた検査が ${finished.length - known.size} 件`);
  return { problems, failed: sum("failed") + Math.max(skipped.length, problems.length), retried: sum("retried"), failedReplies: sum("failedReplies"),
    measured: results.flatMap((one) => one.measured),
    // 子は、親からもらった分も「取りに行った」と数えている
    stats: { real: sum("real") - shelf.shared, replayed: sum("replayed") + shelf.shared, kept: shelf.kept } };
};
