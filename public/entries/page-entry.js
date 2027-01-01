// 読むだけの画面の始まり。上の帯だけを動かす。届かなくても、本文は読めて、帯の行き先も押せる。
import { writeTheme } from "../infra/theme-memory.js";
import * as KonjakuSaved from "../infra/saved/saved-places.js";
import { connectHeader } from "../pages/connect-header.js";

connectHeader(document.querySelector("konjaku-header"), { savedPlaces: KonjakuSaved.openSavedPlaces(() => localStorage), writeTheme });
