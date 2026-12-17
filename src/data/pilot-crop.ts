export const PILOT_CROP = {
  id: "tomato",
  nameEn: "Tomato (Pilot Crop)",
  nameNe: "गोलभेडा (पाइलट बाली)",
  scientificName: "Solanum lycopersicum",
  guidedViews: [
    {
      id: "whole_plant",
      labelEn: "Whole Plant & Neighbors",
      labelNe: "सम्पूर्ण बोट र छेउका बोटहरू",
      promptEn:
        "Step back slightly to show the whole plant and one neighboring plant.",
      promptNe:
        "अलिकति पछाडि सरेर पूरा बोट र छेउको अर्को बोट देखाउनुहोस्।",
    },
    {
      id: "leaf_upper",
      labelEn: "Affected Leaf (Top Side)",
      labelNe: "प्रभावित पातको माथिल्लो भाग",
      promptEn:
        "Hold an affected leaf steady inside the guide box so spots are sharp.",
      promptNe:
        "दाग देखिएको पातलाई फ्रेम भित्र नहल्लाईकन स्थिर राख्नुहोस्।",
    },
    {
      id: "leaf_underside",
      labelEn: "Leaf Underside",
      labelNe: "पातको तल्लो भाग",
      promptEn:
        "Gently turn the leaf over to check for white fuzz, mites, or insects.",
      promptNe:
        "पात पल्टाएर तल्लो भागमा सेतो ढुसी वा कीरा छ कि देखाउनुहोस्।",
    },
    {
      id: "stem_crown",
      labelEn: "Main Stem & Base",
      labelNe: "मुख्य डाँठ र जराको भाग",
      promptEn:
        "Show the main stem near the soil line to check for dark lesions or wilting.",
      promptNe:
        "माटो नजिकको मुख्य डाँठ देखाउनुहोस् (कालो दाग वा ओइलाएको जाँच गर्न)।",
    },
  ],
} as const;
