/* menu-data.js — DEMO DATA ONLY.
   بيانات تجريبية للعرض. الأصناف والأسعار هنا وهمية (مش منيو أي مطعم حقيقي)، ومفيش صور.

   في النسخة الحقيقية الملف ده بيتولّد من ملف الموقع بـ:
       node scripts/extract-menu.mjs path/to/site-build.html
   (شوف README). الملف الحقيقي مش مرفوع في الريبو لأنه محتوى المطعم وصوره. */

window.LOLO_CONFIG = {
  trialMode: false,
  restaurantName: "مطعم تجريبي",
  address: "شارع المثال · مدينة المثال",
  phone: "01000000000",
  whatsappNumber: "",
  paymentMethod: "كاش عند التسليم",

  extras: [
    { id: "cheese", nameAr: "جبنة زيادة", price: null },
    { id: "pickles", nameAr: "بيكلز زيادة", price: null },
    { id: "jalapeno", nameAr: "هالبينو", price: null }
  ],
  meal: { upcharge: null, includes: "بطاطس + مشروب" },

  /* كومبو اختياري: العميل يختار مشروب و/أو بطاطس، والسعر بيتجمع من اللي اختاره */
  combo: {
    required: false,
    label: "كومبو",
    minLabel: "يبدأ من",
    groups: [
      { id: "drink", nameAr: "مشروب", options: [
        { id: "cola", nameAr: "كولا", price: 10 },
        { id: "juice", nameAr: "عصير", price: 25 }
      ] },
      { id: "fries", nameAr: "بطاطس", options: [
        { id: "fries", nameAr: "عادي", price: 30 },
        { id: "cheesefries", nameAr: "جبنة", price: 55 }
      ] }
    ]
  },

  points: { egpPerPoint: null, rewardLabel: "" }
};

window.LOLO_MENU = {
  meta: {
    source: "demo",
    status: "demo",
    currency: "ج.م",
    note: "بيانات تجريبية — أسعار وأسماء وهمية",
    counts: { sections: 3, items: 8 }
  },
  sections: [
    {
      id: "demo_sandwiches",
      headingEn: "Sandwiches",
      headingAr: "ساندويتشات",
      card: "",
      columns: ["Regular", "Large"],
      items: [
        {
          id: "demo-1", nameAr: "ساندويتش دجاج", nameEn: "Chicken Sandwich",
          desc: "خبز · دجاج · صوص · مخلل", badges: [],
          variants: [{ label: "Regular", price: 120 }, { label: "Large", price: 160 }],
          disabled: false, disabledReason: "", note: ""
        },
        {
          id: "demo-2", nameAr: "ساندويتش لحمة", nameEn: "Beef Sandwich",
          desc: "خبز · لحمة · جبنة · صوص", badges: [],
          variants: [{ label: "Regular", price: 140 }, { label: "Large", price: 185 }],
          disabled: false, disabledReason: "", note: ""
        },
        {
          id: "demo-3", nameAr: "ساندويتش مسحب (راب)", nameEn: "Wrap",
          desc: "تورتيلا · دجاج · صوص", badges: [],
          variants: [{ label: "", price: 125 }],
          disabled: false, disabledReason: "", note: ""
        }
      ]
    },
    {
      id: "demo_sides",
      headingEn: "Sides",
      headingAr: "سايد",
      card: "",
      columns: [],
      items: [
        {
          id: "demo-4", nameAr: "بطاطس", nameEn: "Fries",
          desc: "", badges: [],
          variants: [{ label: "", price: 30 }],
          disabled: false, disabledReason: "", note: ""
        },
        {
          id: "demo-5", nameAr: "بطاطس بالجبنة", nameEn: "Cheese Fries",
          desc: "", badges: [],
          variants: [{ label: "", price: 55 }],
          disabled: false, disabledReason: "", note: ""
        },
        {
          id: "demo-6", nameAr: "سلطة كول سلو", nameEn: "Coleslaw",
          desc: "", badges: [],
          variants: [{ label: "", price: 25 }],
          disabled: false, disabledReason: "", note: ""
        }
      ]
    },
    {
      id: "demo_drinks",
      headingEn: "Drinks",
      headingAr: "مشروبات",
      card: "",
      columns: [],
      items: [
        {
          id: "demo-7", nameAr: "كولا", nameEn: "Cola",
          desc: "", badges: [],
          variants: [{ label: "", price: 15 }],
          disabled: false, disabledReason: "", note: ""
        },
        {
          id: "demo-8", nameAr: "مياه", nameEn: "Water",
          desc: "", badges: [],
          variants: [{ label: "", price: 10 }],
          disabled: false, disabledReason: "", note: ""
        }
      ]
    }
  ],
  flags: { disabled: [], omitted: [], price_conflicts: [], notes: [] }
};
