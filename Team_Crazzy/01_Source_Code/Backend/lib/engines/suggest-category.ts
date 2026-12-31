/** Quick keyword guess at the problem type, used before or without the model. */
export function suggestCategory(text: string): string | undefined {
  const rules:[string,RegExp][]=[
    ["C010",/exposed wire|live wire|खुली तार|उघडी तार/i],
    ["C017",/harass|छेड़छाड़|छेडछाड/i],["C018",/child (?:abuse|safety)|बाल सुरक्षा/i],
    ["C026",/death threat|जीवे मार|जान से मार/i],["C030",/confidential medical/i],
    ["C011",/health cent(?:re|er)|आरोग्य केंद्र/i],["C012",/public toilet|सार्वजनिक शौचालय/i],
    ["C014",/land record|सातबारा/i],["C013",/certificate|प्रमाणपत्र/i],
    ["C015",/gram panchayat|ग्रामपंचायत/i],["C016",/public park|उद्यान/i],
    ["C019",/welfare scheme|पेंशन|पेन्शन/i],["C020",/school (?:roof|building|infrastructure)/i],
    ["C021",/bus stop|बस स्थानक/i],["C022",/agricultural extension|कृषी सेवा/i],
    ["C023",/canal|irrigation|कालवा|सिंचाई/i],["C024",/veterinary|पशुवैद्य/i],
    // A leaking pipe that floods a road is a pipe fault, not storm damage.
    ["C003",/pipe.*(leak|burst)|(leak(?:ing)?|burst)\s+(?:water\s+)?pipe|पाईप.*(?:फुट|गळ)|पाइप.*(?:टूट|लीक|रिस)/i],
    ["C025",/ration shop|रेशन दुकान|राशन दुकान/i],["C027",/flood|storm damage|जलभराव/i],
    ["C028",/wrong department/i],["C029",/repeated unresolved/i],
    ["C005",/dirty water|contaminated water|दूषित पाणी|गंदा पानी/i],
    ["C002",/footpath|sidewalk|फुटपाथ/i],
    ["C006",/missed (?:garbage|waste) collection/i],
    ["C001",/pothole|road damage|खड्ड|गड्ढ/i],
    ["C008",/drain|गटार|नाली/i],
    ["C007",/garbage|dumping|कचरा/i],
    ["C009",/street ?light|पथदिव/i],
    ["C004",/water supply|no water|पाणी|पानी/i]
  ];
  return rules.find(([,pattern])=>pattern.test(text))?.[0];
}
