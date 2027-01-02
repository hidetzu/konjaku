// 画面に出す日本語。1 つのキーに 1 文を丸ごと持ち、語をつながない。色の説明（legend.）だけは、区分名に添える字を持つ。
//   {name} は国土地理院の区分名。そのほかは今昔が書いた字で、国土地理院の説明（区分の表の why・risk）ではない。
//   地形の説明は、国土地理院の説明より強くも弱くもしない。18 字まで。
//   見出しと、地図の色の説明と、上の帯に使う。保存、成り立ち、明治期の見かたは、まだ、画面が共通で使う字のほうの同じ字を使うので、替えるときは両方を替える。
//
// 環境: ブラウザと Node。import で読む。橋は globalThis.KonjakuJa

const MESSAGES = {
  // 見出しの上の、資料の名
  "label.landCover": "明治期の地図",
  "label.landform": "いまの地形",

  // 見出し: 明治期の地図の区分
  "headline.landCover.sandAndGravel": "ここは 砂礫地 でした",
  "headline.landCover.muddyGround": "ここは 泥地 でした",
  "headline.landCover.peatland": "ここは 泥炭地 でした",
  "headline.landCover.wetland": "ここは 湿地 でした",
  "headline.landCover.tidalFlatAndBeach": "ここは 干潟・砂浜 でした",
  "headline.landCover.openWater": "ここは 河川・湖沼・海面 でした",
  "headline.landCover.paddy": "ここは 田 でした",
  "headline.landCover.deepPaddy": "ここは 深田 でした",
  "headline.landCover.saltField": "ここは 塩田 でした",
  "headline.landCover.grassland": "ここは 草地 でした",
  "headline.landCover.uncultivatedLand": "ここは 荒地 でした",
  "headline.landCover.reedBed": "ここは ヨシ でした",
  "headline.landCover.thatchGrass": "ここは 茅 でした",

  // 見出し: いまの地形
  "headline.landform.mountainSlope": "ここは、尾根や谷がつくる、傾斜の急な土地",
  "headline.landform.escarpment": "ここは、山地や台地の縁の、極めて急な斜面",
  "headline.landform.landslide": "ここは、斜面が重力で滑り動いてできた土地",
  "headline.landform.terrace": "ここは、周囲より階段状に高い、平らな土地",
  "headline.landform.footslopeDeposit": "ここは、山のふもとに土砂がたまってできた土地",
  "headline.landform.alluvialFan": "ここは、谷の出口に土砂が扇状に広がった土地",
  "headline.landform.naturalLevee": "ここは、川沿いに土砂がたまり少し高い土地",
  "headline.landform.raisedBedRiver": "ここは、周りの土地より高い位置を流れる川",
  "headline.landform.sandBarAndDune": "ここは、波や風が運んだ砂がたまった高まり",
  "headline.landform.shallowDepression": "ここは、まわりよりわずかに低い、くぼんだ土地",
  "headline.landform.floodAndCoastalPlain": "ここは、川や海が運んだ土砂でできた低い平地",
  "headline.landform.backswamp": "ここは、周囲よりわずかに低い、泥の土地",
  "headline.landform.formerRiverChannel": "ここは、かつて川が流れていた、低い土地",
  "headline.landform.scourHole": "ここは、洪水の水が地面をえぐってできたくぼ地",
  "headline.landform.riverbedAndBeach": "ここは、川原や浜辺、岩礁にあたる土地",
  "headline.landform.waterBody": "ここは、海や川、湖などの水面にあたる場所",
  "headline.landform.formerWater": "ここは、かつて水面で、その後陸地にされた土地",
  "headline.landform.cutLand": "ここは、斜面を切り取って造成した土地",
  "headline.landform.leveledFarmland": "ここは、山などを切り開いて整地した農地",
  "headline.landform.polder": "ここは、水面を堤防で仕切り、水を抜いた土地",
  "headline.landform.filledLand": "ここは、土を盛ったり、埋め立てたりした土地",
  "headline.landform.underConstruction": "ここは、資料をつくった時点で工事中だった土地",
  "headline.landform.mountain": "ここは、起伏の大きい尾根と谷からなる地形",
  "headline.landform.residualHill": "ここは、周りから孤立して突き出た岩の高まり",
  "headline.landform.karst": "ここは、雨水が石灰岩を溶かしてできた地形",
  "headline.landform.lowReliefHill": "ここは、起伏の小さい尾根と谷からなる地形",
  "headline.landform.distinctVolcanicLandform": "ここは、火山がつくった、比較的新しい急斜面",
  "headline.landform.indistinctVolcanicLandform": "ここは、侵食で削られた、比較的古い火山の斜面",
  "headline.landform.volcanicHill": "ここは、火山の土砂が侵食されてできた地形",
  "headline.landform.volcanicFootslope": "ここは、火山の土砂がつくる、緩やかな斜面",
  "headline.landform.coarseMapTerrace": "ここは、隆起して、まわりより高くなった平地",
  "headline.landform.lowland": "ここは、水の流れがつくった、平らな低い土地",
  "headline.landform.sandDune": "ここは、風が運んだ砂が小高く積もった地形",
  "headline.landform.lake": "ここは、自然のはたらきでできた湖",
  "headline.landform.mountainAndHill": "ここは、尾根と谷が続く地形",
  "headline.landform.volcanicLandform": "ここは、火山の噴出物や土砂でできた地形",

  // 見出し: いまの地形に、区分名を添える（地図画面）。昔の姿を名指す 3 区分（namesPast）は、上の字を使うので無い
  "headlineWithName.landform.mountainSlope": "ここは {name}（尾根や谷がつくる、傾斜の急な土地）",
  "headlineWithName.landform.escarpment": "ここは {name}（山地や台地の縁の、極めて急な斜面）",
  "headlineWithName.landform.landslide": "ここは {name}（斜面が重力で滑り動いてできた土地）",
  "headlineWithName.landform.terrace": "ここは {name}（周囲より階段状に高い、平らな土地）",
  "headlineWithName.landform.footslopeDeposit": "ここは {name}（山のふもとに土砂がたまってできた土地）",
  "headlineWithName.landform.alluvialFan": "ここは {name}（谷の出口に土砂が扇状に広がった土地）",
  "headlineWithName.landform.naturalLevee": "ここは {name}（川沿いに土砂がたまり少し高い土地）",
  "headlineWithName.landform.raisedBedRiver": "ここは {name}（周りの土地より高い位置を流れる川）",
  "headlineWithName.landform.sandBarAndDune": "ここは {name}（波や風が運んだ砂がたまった高まり）",
  "headlineWithName.landform.shallowDepression": "ここは {name}（まわりよりわずかに低い、くぼんだ土地）",
  "headlineWithName.landform.floodAndCoastalPlain": "ここは {name}（川や海が運んだ土砂でできた低い平地）",
  "headlineWithName.landform.backswamp": "ここは {name}（周囲よりわずかに低い、泥の土地）",
  "headlineWithName.landform.scourHole": "ここは {name}（洪水の水が地面をえぐってできたくぼ地）",
  "headlineWithName.landform.riverbedAndBeach": "ここは {name}（川原や浜辺、岩礁にあたる土地）",
  "headlineWithName.landform.waterBody": "ここは {name}（海や川、湖などの水面にあたる場所）",
  "headlineWithName.landform.cutLand": "ここは {name}（斜面を切り取って造成した土地）",
  "headlineWithName.landform.leveledFarmland": "ここは {name}（山などを切り開いて整地した農地）",
  "headlineWithName.landform.filledLand": "ここは {name}（土を盛ったり、埋め立てたりした土地）",
  "headlineWithName.landform.underConstruction": "ここは {name}（資料をつくった時点で工事中だった土地）",
  "headlineWithName.landform.mountain": "ここは {name}（起伏の大きい尾根と谷からなる地形）",
  "headlineWithName.landform.residualHill": "ここは {name}（周りから孤立して突き出た岩の高まり）",
  "headlineWithName.landform.karst": "ここは {name}（雨水が石灰岩を溶かしてできた地形）",
  "headlineWithName.landform.lowReliefHill": "ここは {name}（起伏の小さい尾根と谷からなる地形）",
  "headlineWithName.landform.distinctVolcanicLandform": "ここは {name}（火山がつくった、比較的新しい急斜面）",
  "headlineWithName.landform.indistinctVolcanicLandform": "ここは {name}（侵食で削られた、比較的古い火山の斜面）",
  "headlineWithName.landform.volcanicHill": "ここは {name}（火山の土砂が侵食されてできた地形）",
  "headlineWithName.landform.volcanicFootslope": "ここは {name}（火山の土砂がつくる、緩やかな斜面）",
  "headlineWithName.landform.coarseMapTerrace": "ここは {name}（隆起して、まわりより高くなった平地）",
  "headlineWithName.landform.lowland": "ここは {name}（水の流れがつくった、平らな低い土地）",
  "headlineWithName.landform.sandDune": "ここは {name}（風が運んだ砂が小高く積もった地形）",
  "headlineWithName.landform.lake": "ここは {name}（自然のはたらきでできた湖）",
  "headlineWithName.landform.mountainAndHill": "ここは {name}（尾根と谷が続く地形）",
  "headlineWithName.landform.volcanicLandform": "ここは {name}（火山の噴出物や土砂でできた地形）",

  // 2 行目: 見出しが明治期のときの、いまの地形
  "second.landform.mountainSlope": "いまの地形は、尾根や谷がつくる、傾斜の急な土地",
  "second.landform.escarpment": "いまの地形は、山地や台地の縁の、極めて急な斜面",
  "second.landform.landslide": "いまの地形は、斜面が重力で滑り動いてできた土地",
  "second.landform.terrace": "いまの地形は、周囲より階段状に高い、平らな土地",
  "second.landform.footslopeDeposit": "いまの地形は、山のふもとに土砂がたまってできた土地",
  "second.landform.alluvialFan": "いまの地形は、谷の出口に土砂が扇状に広がった土地",
  "second.landform.naturalLevee": "いまの地形は、川沿いに土砂がたまり少し高い土地",
  "second.landform.raisedBedRiver": "いまの地形は、周りの土地より高い位置を流れる川",
  "second.landform.sandBarAndDune": "いまの地形は、波や風が運んだ砂がたまった高まり",
  "second.landform.shallowDepression": "いまの地形は、まわりよりわずかに低い、くぼんだ土地",
  "second.landform.floodAndCoastalPlain": "いまの地形は、川や海が運んだ土砂でできた低い平地",
  "second.landform.backswamp": "いまの地形は、周囲よりわずかに低い、泥の土地",
  "second.landform.formerRiverChannel": "いまの地形は、かつて川が流れていた、低い土地",
  "second.landform.scourHole": "いまの地形は、洪水の水が地面をえぐってできたくぼ地",
  "second.landform.riverbedAndBeach": "いまの地形は、川原や浜辺、岩礁にあたる土地",
  "second.landform.waterBody": "いまの地形は、海や川、湖などの水面にあたる場所",
  "second.landform.formerWater": "いまの地形は、かつて水面で、その後陸地にされた土地",
  "second.landform.cutLand": "いまの地形は、斜面を切り取って造成した土地",
  "second.landform.leveledFarmland": "いまの地形は、山などを切り開いて整地した農地",
  "second.landform.polder": "いまの地形は、水面を堤防で仕切り、水を抜いた土地",
  "second.landform.filledLand": "いまの地形は、土を盛ったり、埋め立てたりした土地",
  "second.landform.underConstruction": "いまの地形は、資料をつくった時点で工事中だった土地",
  "second.landform.mountain": "いまの地形は、起伏の大きい尾根と谷からなる地形",
  "second.landform.residualHill": "いまの地形は、周りから孤立して突き出た岩の高まり",
  "second.landform.karst": "いまの地形は、雨水が石灰岩を溶かしてできた地形",
  "second.landform.lowReliefHill": "いまの地形は、起伏の小さい尾根と谷からなる地形",
  "second.landform.distinctVolcanicLandform": "いまの地形は、火山がつくった、比較的新しい急斜面",
  "second.landform.indistinctVolcanicLandform": "いまの地形は、侵食で削られた、比較的古い火山の斜面",
  "second.landform.volcanicHill": "いまの地形は、火山の土砂が侵食されてできた地形",
  "second.landform.volcanicFootslope": "いまの地形は、火山の土砂がつくる、緩やかな斜面",
  "second.landform.coarseMapTerrace": "いまの地形は、隆起して、まわりより高くなった平地",
  "second.landform.lowland": "いまの地形は、水の流れがつくった、平らな低い土地",
  "second.landform.sandDune": "いまの地形は、風が運んだ砂が小高く積もった地形",
  "second.landform.lake": "いまの地形は、自然のはたらきでできた湖",
  "second.landform.mountainAndHill": "いまの地形は、尾根と谷が続く地形",
  "second.landform.volcanicLandform": "いまの地形は、火山の噴出物や土砂でできた地形",

  // 2 行目に、区分名を添える（地図画面）
  "secondWithName.landform.mountainSlope": "いまの地形は {name}（尾根や谷がつくる、傾斜の急な土地）",
  "secondWithName.landform.escarpment": "いまの地形は {name}（山地や台地の縁の、極めて急な斜面）",
  "secondWithName.landform.landslide": "いまの地形は {name}（斜面が重力で滑り動いてできた土地）",
  "secondWithName.landform.terrace": "いまの地形は {name}（周囲より階段状に高い、平らな土地）",
  "secondWithName.landform.footslopeDeposit": "いまの地形は {name}（山のふもとに土砂がたまってできた土地）",
  "secondWithName.landform.alluvialFan": "いまの地形は {name}（谷の出口に土砂が扇状に広がった土地）",
  "secondWithName.landform.naturalLevee": "いまの地形は {name}（川沿いに土砂がたまり少し高い土地）",
  "secondWithName.landform.raisedBedRiver": "いまの地形は {name}（周りの土地より高い位置を流れる川）",
  "secondWithName.landform.sandBarAndDune": "いまの地形は {name}（波や風が運んだ砂がたまった高まり）",
  "secondWithName.landform.shallowDepression": "いまの地形は {name}（まわりよりわずかに低い、くぼんだ土地）",
  "secondWithName.landform.floodAndCoastalPlain": "いまの地形は {name}（川や海が運んだ土砂でできた低い平地）",
  "secondWithName.landform.backswamp": "いまの地形は {name}（周囲よりわずかに低い、泥の土地）",
  "secondWithName.landform.formerRiverChannel": "いまの地形は {name}（かつて川が流れていた、低い土地）",
  "secondWithName.landform.scourHole": "いまの地形は {name}（洪水の水が地面をえぐってできたくぼ地）",
  "secondWithName.landform.riverbedAndBeach": "いまの地形は {name}（川原や浜辺、岩礁にあたる土地）",
  "secondWithName.landform.waterBody": "いまの地形は {name}（海や川、湖などの水面にあたる場所）",
  "secondWithName.landform.formerWater": "いまの地形は {name}（かつて水面で、その後陸地にされた土地）",
  "secondWithName.landform.cutLand": "いまの地形は {name}（斜面を切り取って造成した土地）",
  "secondWithName.landform.leveledFarmland": "いまの地形は {name}（山などを切り開いて整地した農地）",
  "secondWithName.landform.polder": "いまの地形は {name}（水面を堤防で仕切り、水を抜いた土地）",
  "secondWithName.landform.filledLand": "いまの地形は {name}（土を盛ったり、埋め立てたりした土地）",
  "secondWithName.landform.underConstruction": "いまの地形は {name}（資料をつくった時点で工事中だった土地）",
  "secondWithName.landform.mountain": "いまの地形は {name}（起伏の大きい尾根と谷からなる地形）",
  "secondWithName.landform.residualHill": "いまの地形は {name}（周りから孤立して突き出た岩の高まり）",
  "secondWithName.landform.karst": "いまの地形は {name}（雨水が石灰岩を溶かしてできた地形）",
  "secondWithName.landform.lowReliefHill": "いまの地形は {name}（起伏の小さい尾根と谷からなる地形）",
  "secondWithName.landform.distinctVolcanicLandform": "いまの地形は {name}（火山がつくった、比較的新しい急斜面）",
  "secondWithName.landform.indistinctVolcanicLandform": "いまの地形は {name}（侵食で削られた、比較的古い火山の斜面）",
  "secondWithName.landform.volcanicHill": "いまの地形は {name}（火山の土砂が侵食されてできた地形）",
  "secondWithName.landform.volcanicFootslope": "いまの地形は {name}（火山の土砂がつくる、緩やかな斜面）",
  "secondWithName.landform.coarseMapTerrace": "いまの地形は {name}（隆起して、まわりより高くなった平地）",
  "secondWithName.landform.lowland": "いまの地形は {name}（水の流れがつくった、平らな低い土地）",
  "secondWithName.landform.sandDune": "いまの地形は {name}（風が運んだ砂が小高く積もった地形）",
  "secondWithName.landform.lake": "いまの地形は {name}（自然のはたらきでできた湖）",
  "secondWithName.landform.mountainAndHill": "いまの地形は {name}（尾根と谷が続く地形）",
  "secondWithName.landform.volcanicLandform": "いまの地形は {name}（火山の噴出物や土砂でできた地形）",

  // 答えられないわけ。見出しにも、見出しの下の断りにも使う。「無い」と「読めなかった」を混ぜない
  "gap.noLandform": "この場所の地形は、まだ分類できていません",
  "gap.landformUnread": "地形分類を、うまく読み込めませんでした",
  "gap.bothUnread": "昔の土地のデータを、うまく読み込めませんでした",
  "gap.absent": "このあたりは、明治期の地図の範囲の外です",
  "gap.noClass": "明治期の地図では、この場所に色が付いていません",
  "gap.unread": "明治期の地図を、うまく読み込めませんでした",
  "gap.unknownColor": "明治期の地図からは、この場所の区分を読み取れませんでした",
  "gap.line.levee": "明治期の地図では、この場所に堤防が描かれています",
  "gap.coarse": "このあたりは、まだおおまかな区分しかありません",
  // 明治期の断りの後ろに並ぶとき。「このあたりは」が続くと、同じ話の繰り返しに読める
  "gap.coarseAfterNote": "いまの地形は、まだおおまかな区分しかありません",

  // 外から取れなかったとき。absent は取得先に無い、unread は読めなかった、partial は一部だけ読めなかった。
  //   absent は「読み込めません」と言わず、unread と partial は「無い」と言わない
  "error.absent.landform": "この場所の地形は、まだ分類できていません",
  "error.absent.landCover": "このあたりは、明治期の地図の範囲の外です",
  "error.absent.photos": "この場所には、昔の空中写真が残っていません",
  "error.absent.elevation": "この場所の標高は、記録されていません",
  "error.absent.soil": "このデータは、この場所の地盤を含んでいません",
  "error.absent.forecast": "このデータは、この場所の揺れの見込みを含んでいません",
  "error.unread.landform": "地形分類を、うまく読み込めませんでした",
  "error.unread.landCover": "明治期の地図を、うまく読み込めませんでした",
  "error.unread.photos": "昔の空中写真を、うまく読み込めませんでした",
  "error.unread.elevation": "標高を、うまく読み込めませんでした",
  "error.unread.addressSearch": "住所を、うまく調べられませんでした",
  "error.unread.monuments": "災害の碑を、うまく読み込めませんでした",
  "error.unread.walks": "散歩道を、うまく読み込めませんでした",
  "error.unread.border": "土地の境目を、うまく読み込めませんでした",
  "error.unread.soil": "地盤のデータを、うまく読み込めませんでした",
  "error.unread.forecast": "揺れの見込みのデータを、うまく読み込めませんでした",
  "error.unread.pastLand": "昔の土地のデータを、うまく読み込めませんでした",
  "error.unread.town": "街の建物を、うまく読み込めませんでした",
  "error.partial.landform": "地形分類の一部を、うまく読み込めませんでした",
  "error.partial.landCover": "明治期の地図の一部を、うまく読み込めませんでした",
  "error.partial.town": "街の建物の一部を、うまく読み込めませんでした",
  "error.hint.wait": "少し待って、もう一度お試しください",
  "error.hint.offline": "電波の届く所で、もう一度お試しください",

  // 読めなかった物を、人が押して調べ直すとき
  "retry.button": "もう一度調べる",
  "retry.waiting": "もう一度調べています",
  "retry.done": "読み込めました",
  "retry.oneLeft": "「{name}」を、うまく読み込めませんでした。その節から、もう一度調べられます",
  "retry.someLeft": "まだ読み込めないものがあります",

  // 地図の色の説明。1 行が 1 つの色
  "legend.current": "{name}（ここ）",
  "legend.merged": "{name}など",
  "legend.names": "{names}、{name}",
  "legend.moreColors": "ほか {count} 色を見る",
  "legend.showAll": "すべて見る",

  // 線の上で、地面の高さが変わる所。{side} は向きの名。fromHere は、ここがその途中のときで、上る側から言う
  "landChange.up": "{side}へ {distance}m ほどで、地面が高くなります",
  "landChange.down": "{side}へ {distance}m ほどで、地面が低くなります",
  "landChange.fromHere": "ここから{side}へ、地面が高くなっています",

  // 線の全部。平らと言うのは、高い所と低い所の差が 4m までのとき
  "landProfile.flat": "{line} {length}km は、ほぼ平らです",

  // 高さのグラフ。{place} は「西 400m」のような、ここからの位置
  "landProfile.height": "{height}m",
  "landProfile.here": "ここ",
  "landProfile.place": "{side} {distance}m",
  "landProfile.up": "高くなる",
  "landProfile.down": "低くなる",
  "landProfile.absent": "標高が無い",
  "landProfile.unread": "標高を読めない",
  "landProfile.reading.line": "ここを通る、{start}から{end}への {length}m の高さ",
  "landProfile.reading.end": "{side}の端は {height}m",
  "landProfile.reading.here": "ここは {height}m",
  "landProfile.reading.absent": "{from} から {to} までは、標高がありません",
  "landProfile.reading.unread": "{from} から {to} までは、標高を読み込めませんでした",
  "landProfile.reading.moreGaps": "ほかに {count} か所で、線が切れています",
  "landProfile.outside": "細かい標高のデータが無い場所です",
  "landProfile.eastWest": "東西",
  "landProfile.northSouth": "南北",
  // グラフの下の注。hereFrom は、グラフと違う細かさの資料から読んだとき。unknown は、途中に標高が無いか読めず、在るとも無いとも言えないとき
  "landProfile.note.line": "ここを通る{line}の線の高さです。高さは強調しています",
  "landProfile.note.sea": "青い点線は、0m（海面の高さ）です",
  "landProfile.note.here": "「ここ」は {height}m。この 1 点だけの値です",
  "landProfile.note.hereFrom": "「ここ」の標高は {height}m（{source}）。この 1 点だけの値です",
  "landProfile.note.unknown": "地面の高さが大きく変わる所が在るかは、分かりません",

  // くわしく画面の「昔」の最初の 1 文。水面と呼ぶのは「河川・湖沼・海面」だけ。photos は、明治期を言えないとき
  "past.waterSurface": "水面だった所の、明治期から今まで",
  "past.named": "{name} だった所の、明治期から今まで",
  "past.photos": "空中写真で見る、昔から今まで",
  "past.changes": "移り変わり",
  "past.names": "いまの地名を重ねる",
  "past.namesUnread": "いまの地名を、読み込めませんでした",
  "past.around": "明治期の、まわりのようす",
  // 絵の下の断り。strip は、年代を選べるとき。何が写っているかを調べていないことは、いつもこのあとに続ける
  "past.note.strip": "押すと、大きい枠に出ます。並びの絵は、どれも同じ場所、同じ広さです。",
  "past.note.pair": "2 枚とも、同じ場所、同じ広さです。",

  // 「昔」の、まわりのようす。まわりでいちばん広い区分と、その割合
  //   sameAsHere は、ここと同じ区分のとき。違うときに「も」と言うと、ここもそうだったと読まれる
  //   coloredOnly は、色の無い所や、地図の無い所が混じるとき。水面と呼ぶのは「河川・湖沼・海面」だけ
  "area.sameAsHere.waterSurface": "まわり{size} も、{percent}% が水面でした",
  "area.sameAsHere.named": "まわり{size} も、{percent}% が {name} でした",
  "area.different.waterSurface": "まわり{size} は、{percent}% が水面でした",
  "area.different.named": "まわり{size} は、{percent}% が {name} でした",
  "area.sameAsHere.waterSurface.coloredOnly": "まわり{size} も、色の付いた所では、{percent}% が水面でした",
  "area.sameAsHere.named.coloredOnly": "まわり{size} も、色の付いた所では、{percent}% が {name} でした",
  "area.different.waterSurface.coloredOnly": "まわり{size} は、色の付いた所では、{percent}% が水面でした",
  "area.different.named.coloredOnly": "まわり{size} は、色の付いた所では、{percent}% が {name} でした",

  // くわしく画面の「近く」の最初の 1 文
  "monument.nearest": "いちばん近い碑は、{direction}へ {distance} の「{name}」",
  "monument.nearestHere": "いちばん近い碑は、すぐそばの「{name}」",
  // 「近く」の土地の境目。{place} は「東へ 90m」。「変わります」と言わない。向こうが水のことがあり、土地が変わる話に読まれる
  "border.between": "{place} に、「{from}」と「{to}」の境目があります。",
  "border.betweenHere": "すぐそばに、「{from}」と「{to}」の境目があります。",
  // いまの街の写真。押すまで、場所はどこにも渡らない
  "street.link": "Google ストリートビューで、ここを見る ↗",
  "street.note": "押すと、この場所が Google に送られます。近くに写真が無い場所もあります。",

  // 街の立体。見せている所に明治期の水面が在るときだけ、水面と言う
  "town.headingWater": "いまの街の足元に、明治期の水面",
  "town.heading": "いまの街を、立体で",
  "town.open": "街を立体で見る",
  "town.onPc": "パソコンなら、街を立体で見られます",
  "town.reading": "街を読んでいます",
  "town.unable": "この端末では、立体を出せません。下の一覧は、そのまま見られます。",
  "town.label": "いまの街を、ななめ上から見た立体の絵",
  "town.here": "ここ",
  "town.water": "明治期の水面",
  "town.left": "左へ回す",
  "town.right": "右へ回す",
  "town.near": "近づく",
  "town.far": "離れる",
  "town.reset": "はじめの向き",
  "town.gap": "街が切れている先は、建物のデータがありません。",
  "town.note": "建物は、いまの形です。昔の建物ではありません。明治期の水面の位置には、ずれが在ります。",
  "town.noteBuildings": "建物は、いまの形です。昔の建物ではありません。",

  // くわしく画面のいちばん上の、節へ動く行。言い切れることが無い節は、何が在るかだけを言う
  "jump.past.landCover": "明治期から今までの移り変わり",
  "jump.past.photos": "昔から今までの移り変わり",
  "jump.past.other": "明治期の地図と、空中写真",
  "jump.land": "高さと、成り立ち",
  "jump.near.monument": "いちばん近い碑、{place}",
  "jump.near.other": "碑と、土地の境目",

  // 上の帯の ☆ の読み上げ。控えを読めないときは、件数を言わない
  "savedPlaces.link": "保存した場所",
  "savedPlaces.linkWithCount": "保存した場所 {count} 件",
};

// 文と文のあいだ
const SENTENCE_BREAK = "。";

// 見出しの終わりで、途中で折り返さない字
const UNBROKEN_ENDING = "でした";

// 途中で切ってはいけない見出し。わけを言う字と、切ると逆の意味や、いまのことの言い切りに読める地形。
//   地形を増やすとき、切った形を読んで、変わるならここへ足す。
const WHOLE_LANDFORMS = ["landform.polder", "landform.underConstruction", "landform.landslide", "landform.raisedBedRiver", "landform.shallowDepression"];
const WHOLE_HEADLINES = new Set([
  ...Object.keys(MESSAGES).filter((key) => key.startsWith("gap.")),
  ...WHOLE_LANDFORMS.flatMap((landform) => [`headline.${landform}`, `headlineWithName.${landform}`]),
]);

export { MESSAGES, SENTENCE_BREAK, UNBROKEN_ENDING, WHOLE_HEADLINES };
globalThis.KonjakuJa = { MESSAGES, SENTENCE_BREAK, UNBROKEN_ENDING, WHOLE_HEADLINES };   // globalThis から引いている側（検査）のための橋
