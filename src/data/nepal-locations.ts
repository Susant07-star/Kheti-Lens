export interface NepalMunicipality {
  nameEn: string;
  nameNe: string;
  wards: string[];
  /** Representative administrative area point — area-level metadata ONLY, never exact farmer GPS */
  repLat: number;
  repLng: number;
  elevationMeters: number;
  elevationSource: string;
  agroZoneEn: string;
  agroZoneNe: string;
}

export interface NepalDistrict {
  nameEn: string;
  nameNe: string;
  provinceEn: string;
  provinceNe: string;
  municipalities: NepalMunicipality[];
}

export const NEPAL_DISTRICTS: NepalDistrict[] = [
  {
    nameEn: "Kavrepalanchok",
    nameNe: "काभ्रेपलाञ्चोक",
    provinceEn: "Bagmati Province",
    provinceNe: "बागमती प्रदेश",
    municipalities: [
      {
        nameEn: "Panchkhal Municipality",
        nameNe: "पाँचखाल नगरपालिका",
        wards: [
          "Ward 1",
          "Ward 2",
          "Ward 3",
          "Ward 4",
          "Ward 5",
          "Ward 6",
          "Ward 7",
          "Ward 8",
          "Ward 9",
        ],
        repLat: 27.6486,
        repLng: 85.6203,
        elevationMeters: 865,
        elevationSource: "SRTM 30m area-level reference (Panchkhal Valley)",
        agroZoneEn: "Mid-Hill Valley Vegetable Belt",
        agroZoneNe: "मध्यपहाडी उपत्यका तरकारी पकेट क्षेत्र",
      },
      {
        nameEn: "Banepa Municipality",
        nameNe: "बनेपा नगरपालिका",
        wards: [
          "Ward 1",
          "Ward 2",
          "Ward 3",
          "Ward 4",
          "Ward 5",
          "Ward 6",
          "Ward 7",
          "Ward 8",
        ],
        repLat: 27.6298,
        repLng: 85.5214,
        elevationMeters: 1475,
        elevationSource: "SRTM 30m area-level reference (Banepa)",
        agroZoneEn: "Mid-Hill",
        agroZoneNe: "मध्यपहाडी क्षेत्र",
      },
      {
        nameEn: "Dhulikhel Municipality",
        nameNe: "धुलिखेल नगरपालिका",
        wards: ["Ward 1", "Ward 2", "Ward 3", "Ward 4", "Ward 5", "Ward 6"],
        repLat: 27.6221,
        repLng: 85.5561,
        elevationMeters: 1550,
        elevationSource: "SRTM 30m area-level reference (Dhulikhel)",
        agroZoneEn: "Mid-Hill",
        agroZoneNe: "मध्यपहाडी क्षेत्र",
      },
    ],
  },
  {
    nameEn: "Chitwan",
    nameNe: "चितवन",
    provinceEn: "Bagmati Province",
    provinceNe: "बागमती प्रदेश",
    municipalities: [
      {
        nameEn: "Bharatpur Metropolitan City",
        nameNe: "भरतपुर महानगरपालिका",
        wards: [
          "Ward 4",
          "Ward 7",
          "Ward 10",
          "Ward 15",
          "Ward 18",
          "Ward 21",
          "Ward 25",
        ],
        repLat: 27.6833,
        repLng: 84.4333,
        elevationMeters: 208,
        elevationSource: "SRTM 30m area-level reference (Bharatpur)",
        agroZoneEn: "Inner Terai Plains",
        agroZoneNe: "भित्री मधेस समतल",
      },
      {
        nameEn: "Ratnanagar Municipality",
        nameNe: "रत्ननगर नगरपालिका",
        wards: ["Ward 1", "Ward 2", "Ward 3", "Ward 5", "Ward 8", "Ward 12"],
        repLat: 27.6267,
        repLng: 84.5117,
        elevationMeters: 195,
        elevationSource: "SRTM 30m area-level reference (Ratnanagar)",
        agroZoneEn: "Inner Terai Plains",
        agroZoneNe: "भित्री मधेस समतल",
      },
      {
        nameEn: "Khairahani Municipality",
        nameNe: "खैरहनी नगरपालिका",
        wards: ["Ward 1", "Ward 4", "Ward 6", "Ward 8", "Ward 10"],
        repLat: 27.6104,
        repLng: 84.5761,
        elevationMeters: 190,
        elevationSource: "SRTM 30m area-level reference (Khairahani)",
        agroZoneEn: "Inner Terai Vegetable Pocket",
        agroZoneNe: "भित्री मधेस तरकारी क्षेत्र",
      },
    ],
  },
  {
    nameEn: "Bardiya",
    nameNe: "बर्दिया",
    provinceEn: "Lumbini Province",
    provinceNe: "लुम्बिनी प्रदेश",
    municipalities: [
      {
        nameEn: "Rajapur Municipality",
        nameNe: "राजापुर नगरपालिका",
        wards: [
          "Ward 1",
          "Ward 3",
          "Ward 5",
          "Ward 7",
          "Ward 8",
          "Ward 9",
          "Ward 10",
        ],
        repLat: 28.4342,
        repLng: 81.0964,
        elevationMeters: 145,
        elevationSource: "SRTM 30m area-level reference (Rajapur)",
        agroZoneEn: "Western Terai Plains",
        agroZoneNe: "पश्चिम तराई समतल",
      },
      {
        nameEn: "Gulariya Municipality",
        nameNe: "गुलरिया नगरपालिका",
        wards: ["Ward 1", "Ward 4", "Ward 6", "Ward 8", "Ward 11"],
        repLat: 28.2058,
        repLng: 81.3453,
        elevationMeters: 152,
        elevationSource: "SRTM 30m area-level reference (Gulariya)",
        agroZoneEn: "Western Terai Plains",
        agroZoneNe: "पश्चिम तराई समतल",
      },
    ],
  },
  {
    nameEn: "Lalitpur",
    nameNe: "ललितपुर",
    provinceEn: "Bagmati Province",
    provinceNe: "बागमती प्रदेश",
    municipalities: [
      {
        nameEn: "Godawari Municipality",
        nameNe: "गोदावरी नगरपालिका",
        wards: [
          "Ward 1",
          "Ward 2",
          "Ward 3",
          "Ward 5",
          "Ward 8",
          "Ward 10",
          "Ward 14",
        ],
        repLat: 27.5961,
        repLng: 85.3772,
        elevationMeters: 1480,
        elevationSource: "SRTM 30m area-level reference (Godawari)",
        agroZoneEn: "Kathmandu Valley Fringe",
        agroZoneNe: "उपत्यका काँठ क्षेत्र",
      },
      {
        nameEn: "Lalitpur Metropolitan City",
        nameNe: "ललितपुर महानगरपालिका",
        wards: [
          "Ward 15",
          "Ward 21",
          "Ward 23",
          "Ward 25",
          "Ward 27",
          "Ward 28",
        ],
        repLat: 27.6644,
        repLng: 85.3188,
        elevationMeters: 1330,
        elevationSource: "SRTM 30m area-level reference (Lalitpur)",
        agroZoneEn: "Kathmandu Valley Peri-Urban",
        agroZoneNe: "उपत्यका परि-शहरी खेती",
      },
    ],
  },
  {
    nameEn: "Kathmandu",
    nameNe: "काठमाडौं",
    provinceEn: "Bagmati Province",
    provinceNe: "बागमती प्रदेश",
    municipalities: [
      {
        nameEn: "Tokha Municipality",
        nameNe: "टोखा नगरपालिका",
        wards: ["Ward 1", "Ward 2", "Ward 3", "Ward 5", "Ward 7"],
        repLat: 27.7681,
        repLng: 85.3278,
        elevationMeters: 1390,
        elevationSource: "SRTM 30m area-level reference (Tokha)",
        agroZoneEn: "Kathmandu Valley Tunnel Farming",
        agroZoneNe: "उपत्यका टनेल तरकारी खेती",
      },
      {
        nameEn: "Chandragiri Municipality",
        nameNe: "चन्द्रागिरि नगरपालिका",
        wards: ["Ward 1", "Ward 4", "Ward 8", "Ward 12", "Ward 15"],
        repLat: 27.6939,
        repLng: 85.2244,
        elevationMeters: 1420,
        elevationSource: "SRTM 30m area-level reference (Chandragiri)",
        agroZoneEn: "Kathmandu Valley West",
        agroZoneNe: "उपत्यका पश्चिमी क्षेत्र",
      },
    ],
  },
  {
    nameEn: "Bhaktapur",
    nameNe: "भक्तपुर",
    provinceEn: "Bagmati Province",
    provinceNe: "बागमती प्रदेश",
    municipalities: [
      {
        nameEn: "Changunarayan Municipality",
        nameNe: "चाँगुनारायण नगरपालिका",
        wards: ["Ward 1", "Ward 2", "Ward 4", "Ward 6", "Ward 8", "Ward 9"],
        repLat: 27.7161,
        repLng: 85.4278,
        elevationMeters: 1460,
        elevationSource: "SRTM 30m area-level reference (Changunarayan)",
        agroZoneEn: "Kathmandu Valley Vegetable Zone",
        agroZoneNe: "उपत्यका तरकारी क्षेत्र",
      },
      {
        nameEn: "Suryabinayak Municipality",
        nameNe: "सूर्यविनायक नगरपालिका",
        wards: ["Ward 1", "Ward 4", "Ward 7", "Ward 8", "Ward 10"],
        repLat: 27.6562,
        repLng: 85.4314,
        elevationMeters: 1365,
        elevationSource: "SRTM 30m area-level reference (Suryabinayak)",
        agroZoneEn: "Kathmandu Valley East",
        agroZoneNe: "उपत्यका पूर्वी क्षेत्र",
      },
    ],
  },
  {
    nameEn: "Kaski",
    nameNe: "कास्की",
    provinceEn: "Gandaki Province",
    provinceNe: "गण्डकी प्रदेश",
    municipalities: [
      {
        nameEn: "Pokhara Metropolitan City",
        nameNe: "पोखरा महानगरपालिका",
        wards: [
          "Ward 13",
          "Ward 19",
          "Ward 25",
          "Ward 28",
          "Ward 30",
          "Ward 32",
        ],
        repLat: 28.2096,
        repLng: 83.9856,
        elevationMeters: 827,
        elevationSource: "SRTM 30m area-level reference (Pokhara Valley)",
        agroZoneEn: "High-Rainfall Mid-Hill Valley",
        agroZoneNe: "अधिक वर्षा हुने मध्यपहाडी उपत्यका",
      },
      {
        nameEn: "Annapurna Rural Municipality",
        nameNe: "अन्नपूर्ण गाउँपालिका",
        wards: ["Ward 1", "Ward 2", "Ward 3", "Ward 6"],
        repLat: 28.2872,
        repLng: 83.8294,
        elevationMeters: 1580,
        elevationSource: "SRTM 30m area-level reference (Annapurna RM)",
        agroZoneEn: "Mid-Hill Slopes",
        agroZoneNe: "मध्यपहाडी भिरालो क्षेत्र",
      },
    ],
  },
  {
    nameEn: "Makwanpur",
    nameNe: "मकवानपुर",
    provinceEn: "Bagmati Province",
    provinceNe: "बागमती प्रदेश",
    municipalities: [
      {
        nameEn: "Thaha Municipality (Palung)",
        nameNe: "थाहा नगरपालिका (पालुङ)",
        wards: ["Ward 1", "Ward 2", "Ward 3", "Ward 4", "Ward 6", "Ward 9"],
        repLat: 27.6382,
        repLng: 85.0847,
        elevationMeters: 1780,
        elevationSource: "SRTM 30m area-level reference (Palung Valley)",
        agroZoneEn: "Cool Mid-Hill Commercial Vegetable Hub",
        agroZoneNe: "चिसो मध्यपहाडी व्यावसायिक तरकारी क्षेत्र",
      },
      {
        nameEn: "Hetauda Sub-Metropolitan City",
        nameNe: "हेटौंडा उपमहानगरपालिका",
        wards: ["Ward 4", "Ward 6", "Ward 11", "Ward 16", "Ward 18"],
        repLat: 27.4287,
        repLng: 85.0322,
        elevationMeters: 465,
        elevationSource: "SRTM 30m area-level reference (Hetauda)",
        agroZoneEn: "Inner Terai Valley",
        agroZoneNe: "भित्री मधेस उपत्यका",
      },
    ],
  },
  {
    nameEn: "Dhading",
    nameNe: "धादिङ",
    provinceEn: "Bagmati Province",
    provinceNe: "बागमती प्रदेश",
    municipalities: [
      {
        nameEn: "Dhunibesi Municipality",
        nameNe: "धुनीबेंशी नगरपालिका",
        wards: ["Ward 1", "Ward 4", "Ward 6", "Ward 7", "Ward 9"],
        repLat: 27.7176,
        repLng: 85.1544,
        elevationMeters: 860,
        elevationSource: "SRTM 30m area-level reference (Dhunibesi)",
        agroZoneEn: "Highway Vegetable Corridor",
        agroZoneNe: "राजमार्ग तरकारी करिडोर",
      },
      {
        nameEn: "Thakre Rural Municipality",
        nameNe: "थाक्रे गाउँपालिका",
        wards: ["Ward 1", "Ward 3", "Ward 6", "Ward 8", "Ward 11"],
        repLat: 27.7429,
        repLng: 85.1156,
        elevationMeters: 920,
        elevationSource: "SRTM 30m area-level reference (Thakre)",
        agroZoneEn: "Mid-Hill River Basin",
        agroZoneNe: "मध्यपहाडी नदी किनार क्षेत्र",
      },
    ],
  },
  {
    nameEn: "Rupandehi",
    nameNe: "रुपन्देही",
    provinceEn: "Lumbini Province",
    provinceNe: "लुम्बिनी प्रदेश",
    municipalities: [
      {
        nameEn: "Tilottama Municipality",
        nameNe: "तिलोत्तमा नगरपालिका",
        wards: ["Ward 1", "Ward 5", "Ward 9", "Ward 13", "Ward 17"],
        repLat: 27.6253,
        repLng: 83.4651,
        elevationMeters: 125,
        elevationSource: "SRTM 30m area-level reference (Tilottama)",
        agroZoneEn: "Central Terai Plains",
        agroZoneNe: "मध्य तराई समतल",
      },
      {
        nameEn: "Siddharthanagar Municipality",
        nameNe: "सिद्धार्थनगर नगरपालिका",
        wards: ["Ward 2", "Ward 6", "Ward 9", "Ward 12"],
        repLat: 27.5065,
        repLng: 83.4508,
        elevationMeters: 108,
        elevationSource: "SRTM 30m area-level reference (Bhairahawa)",
        agroZoneEn: "Central Terai Plains",
        agroZoneNe: "मध्य तराई समतल",
      },
    ],
  },
  {
    nameEn: "Morang",
    nameNe: "मोरङ",
    provinceEn: "Koshi Province",
    provinceNe: "कोशी प्रदेश",
    municipalities: [
      {
        nameEn: "Sundarharaicha Municipality",
        nameNe: "सुन्दरहरैंचा नगरपालिका",
        wards: ["Ward 2", "Ward 5", "Ward 8", "Ward 10", "Ward 12"],
        repLat: 26.6634,
        repLng: 87.3869,
        elevationMeters: 120,
        elevationSource: "SRTM 30m area-level reference (Sundarharaicha)",
        agroZoneEn: "Eastern Terai Plains",
        agroZoneNe: "पूर्वी तराई समतल",
      },
      {
        nameEn: "Biratnagar Metropolitan City",
        nameNe: "विराटनगर महानगरपालिका",
        wards: ["Ward 4", "Ward 11", "Ward 14", "Ward 19"],
        repLat: 26.4525,
        repLng: 87.2718,
        elevationMeters: 72,
        elevationSource: "SRTM 30m area-level reference (Biratnagar)",
        agroZoneEn: "Eastern Terai Plains",
        agroZoneNe: "पूर्वी तराई समतल",
      },
    ],
  },
  {
    nameEn: "Jhapa",
    nameNe: "झापा",
    provinceEn: "Koshi Province",
    provinceNe: "कोशी प्रदेश",
    municipalities: [
      {
        nameEn: "Birtamode Municipality",
        nameNe: "बिर्तामोड नगरपालिका",
        wards: ["Ward 1", "Ward 3", "Ward 6", "Ward 9"],
        repLat: 26.6431,
        repLng: 87.9896,
        elevationMeters: 124,
        elevationSource: "SRTM 30m area-level reference (Birtamode)",
        agroZoneEn: "Eastern Terai Humid Plains",
        agroZoneNe: "पूर्वी तराई आर्द्र समतल",
      },
      {
        nameEn: "Damak Municipality",
        nameNe: "दमक नगरपालिका",
        wards: ["Ward 1", "Ward 4", "Ward 7", "Ward 9"],
        repLat: 26.6662,
        repLng: 87.6947,
        elevationMeters: 132,
        elevationSource: "SRTM 30m area-level reference (Damak)",
        agroZoneEn: "Eastern Terai Plains",
        agroZoneNe: "पूर्वी तराई समतल",
      },
    ],
  },
];

export function findNearestReferenceArea(
  lat: number,
  lng: number
): {
  district: NepalDistrict;
  municipality: NepalMunicipality;
  distanceKm: number;
} {
  let best = {
    district: NEPAL_DISTRICTS[0],
    municipality: NEPAL_DISTRICTS[0].municipalities[0],
    distanceKm: Number.POSITIVE_INFINITY,
  };

  for (const district of NEPAL_DISTRICTS) {
    for (const muni of district.municipalities) {
      const d = haversineKm(lat, lng, muni.repLat, muni.repLng);
      if (d < best.distanceKm) {
        best = { district, municipality: muni, distanceKm: d };
      }
    }
  }
  return best;
}

function haversineKm(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}
