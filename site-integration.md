# ربط الموقع/التطبيق بالداشبورد

الموقع بيبعت الأوردر JSON على `POST /api/orders` بتاع الداشبورد.

## 1) شكل الأوردر

```json
{
  "source": "site",
  "orderType": "app",
  "customer": {
    "name": "محمود السيد",
    "phone": "01098765432",
    "address": "شارع الجيش · برج النخيل · الدور ٣ · شقة ١٢",
    "notes": "من غير مخلل"
  },
  "lines": [
    {
      "name": "أورينتال تشيكن",
      "variant": "Rgular",
      "opt": "",
      "meal": false,
      "combo": [ { "name": "بيج كولا", "qty": 2 }, { "name": "بطاطس جبنة", "qty": 1 } ],
      "extras": [ { "name": "جبنة زيادة" } ],
      "notes": "حراقة",
      "qty": 2,
      "price": 195
    }
  ],
  "total": 550,
  "payment": "كاش عند التسليم"
}
```

- **العنوان مطلوب** (المطعم بيوصّل بنفسه). لو وصل فاضي، الداشبورد بتنبه الكاشير إن الأوردر من غير عنوان.
- **مفيش** `zone` ولا `deliveryFee` ولا رسوم توصيل. لو اتبعتوا، السيرفر بيتجاهلهم.
- `price` في السطر = سعر الوحدة شامل الكومبو والإضافات.
- `total` اختياري: السيرفر بيحسبه من مجموع السطور لو مش موجود.

## 2) الرد

```json
{
  "ok": true,
  "id": "ord-...",
  "number": 12,
  "statusUrl": "/api/orders/ord-...",
  "statusPage": "/order-status.html?id=ord-..."
}
```

`statusPage` هو لينك صفحة حالة الأوردر للعميل (بتتحدث لوحدها). اعرضه للعميل بعد ما يطلب،
أو استخدم `statusUrl` في التطبيق نفسه.

## 3) الحالة للعميل

`GET /api/orders/<id>` → 

```json
{ "id": "ord-...", "number": 12, "status": "pending", "createdAt": "...", "decidedAt": null, "readyAt": null }
```

`status` واحد من: `pending` (مستني قرار) · `accepted` (بيتجهّز) · `ready` (جاهز) · `rejected` (اتلغى).

## 4) الكود اللي بيتضاف في الموقع

جنب دالة `orderText()` (حوالي سطر 1104 في `lolo-order-trial-v31.html`):

```js
var DASH_URL = "https://dash.example.com";   // لينك النفق أو السيرفر

function sendToDashboard() {
  var payload = {
    source: "site",
    orderType: "app",
    customer: {
      name: val("coName"),
      phone: digits(val("coPhone")),
      address: val("coAddr"),          // مطلوب
      notes: val("coNotes")
    },
    lines: CART.map(function (l) {
      return {
        name: l.nameAr,
        variant: l.variant || l.meatLabel || "",
        opt: l.opt || "",
        meal: !!l.meal,
        combo: (l.combo || []).map(function (c) { return { name: c.nameAr, qty: c.qty }; }),
        extras: (l.extras || []).map(function (e) { return { name: e.nameAr }; }),
        notes: l.notes || "",
        qty: l.qty,
        price: l.price
      };
    }),
    total: totals().total,
    payment: CFG.paymentMethod || "كاش عند التسليم"
  };
  return fetch(DASH_URL + "/api/orders", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  }).then(function (r) {
    if (!r.ok) throw new Error("dashboard " + r.status);
    return r.json();
  });
}
```

وفي المكان اللي كان بيبعت الواتساب (حوالي سطر 1309). مفيش واتساب خلاص — `whatsappNumber` في الكونفيج
بقى `""`، فلو الإرسال فشل اعرض للعميل رسالة ورقم المطعم:

```js
sendToDashboard()
  .then(function (res) {
    LAST_ORDER = res;            // فيه number و statusPage
    // اعرض للعميل: "أوردرك #" + res.number + " وصل المطعم"
  })
  .catch(function () {
    // لو الداشبورد وقع: رسالة للعميل + رقم المطعم (مفيش واتساب)
    alert("مش قادرين نبعت أوردرك دلوقتي. كلم المطعم: 01000000000");
  });
```

## 5) ملاحظات

- الموقع لازم يبقى على **https**، ولينك الداشبورد كمان https (النفق بيعمل كده). المتصفح بيمنع أي إرسال
  من https لـ http.
- السيرفر بيفتح CORS (`Access-Control-Allow-Origin: *`)، فالإرسال من أي دومين شغال.
- لو السيرفر متشغّل بـ `DASHBOARD_TOKEN`، ده بيمنع القبول/الرفض من بره — **مش** بيمنع إرسال أوردر جديد.
  الإرسال لازم يفضل مفتوح عشان العميل يقدر يطلب.
- الأوردر بيتسجل على السيرفر الأول، فلو الداشبورد كان مقفول الأوردر مش بيضيع.
- بيانات المطعم (العنوان والرقم) في `menu-data.js` → `window.LOLO_CONFIG`: العنوان
  "شارع المثال · مدينة المثال" والرقم **01000000000**.
  لو نسخة الموقع لسه فيها العنوان القديم أو رقم الواتساب، حدّثها بنفس القيم.
