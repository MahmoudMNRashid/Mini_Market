import Product from "../models/product.js";
import Category from "../models/category.js";
import { httpError } from "../utils/httpError.js";
import { roundSyp, ceilSyp } from "../utils/priceRound.js";
import { directSyp } from "../utils/retailPrice.js";
import { parseTiers, tierPrice } from "../utils/marginTiers.js";

export const DEFAULT_MARGIN = 12.5; // نسبة الربح الافتراضية لقائمة الزبائن (%)

// بالليرة: سعر الطرد المسجّل بالليرة بيضل متل ما هو، أي شي محوّل أو مقسوم بيتقرّب بخطوة على قد السعر (utils/priceRound.js)
const wholesaleRow = (p, rate) => {
  const toSyp = (n) => (p.currency === "USD" ? n * rate : n);
  return {
    _id: p._id,
    productName: p.productName,
    unitsPerPackage: p.unitsPerPackage,
    packagePrice: p.currency === "USD" ? roundSyp(toSyp(p.wholesalePackagePrice)) : p.wholesalePackagePrice,
    unitPrice: roundSyp(toSyp(p.wholesalePackagePrice / p.unitsPerPackage)),
  };
};

// سعر المبيع للوحدة = سعر الجملة للوحدة + الربح، بيتقرّب لفوق (ما منبيع تحت نسبة الربح)
const retailRow = (p, rate, margin) => {
  const unitSyp = (p.wholesalePackagePrice / p.unitsPerPackage) * (p.currency === "USD" ? rate : 1);
  return { _id: p._id, productName: p.productName, price: ceilSyp(unitSyp * (1 + margin / 100)) };
};

// سعر المبيع اللي كتبه صاحب المحل. price: null ← المنتج بيطلع بالقائمة بلا سعر («—»)
const directRow = (p, rate) => ({ _id: p._id, productName: p.productName, price: directSyp(p, rate) });

// سعر المبيع بالشرائح: الشريحة بتنختار بسعر الوحدة الخام بالليرة، والتقريب لفوق لأقرب 500 (utils/marginTiers.js)
const tiersRow = (p, rate, tiers) => {
  const unitSyp = (p.wholesalePackagePrice / p.unitsPerPackage) * (p.currency === "USD" ? rate : 1);
  return { _id: p._id, productName: p.productName, price: tierPrice(unitSyp, tiers) };
};

// useDirect: سعر المبيع المكتوب بالمنتج بيغلب النسبة والشرائح، واللي ما إلو بيرجع للحساب العادي
const withDirect = (calc, rate) => (p) => {
  const direct = directSyp(p, rate);
  return direct == null ? calc(p) : { _id: p._id, productName: p.productName, price: direct };
};

const escapeHtml = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const fmt = (n) => Number(n).toLocaleString("en-US");

// ── قائمة أسعار فئة ────────────────────────────────────────────────────────
// GET /api/v2/price-list?categoryId=<id>&rate=13500[&type=wholesale|retail][&pricing=margin|direct|tiers][&margin=12.5][&tiers=1000:100,*:8][&useDirect=1][&format=html]
// wholesale (لصاحب المحل): العدد + سعر الطرد + سعر الوحدة
// retail (للزبائن): الاسم + سعر المبيع للوحدة فقط (ما في أسعار جملة ولا سعر صرف)
//   pricing=margin (الافتراضي): سعر الجملة + نسبة الربح
//   pricing=direct: سعر المبيع المكتوب بالمنتج (retailPrice)، واللي ما إلو سعر بيطلع price: null
//   pricing=tiers: شرائح الربح حسب سعر الوحدة (tiers=...)، تقريب لفوق لأقرب 500
//   useDirect=1: retailPrice (إن وجد) بيغلب بوضعي margin و tiers
// فئة أب ← منتجات الأب نفسه (بدون عنوان) + قسم لكل فئة فرعية
export const getPriceList = async (req, res, next) => {
  try {
    const { categoryId, format } = req.query;
    const type = req.query.type || "wholesale";
    const rate = req.query.rate ? Number(req.query.rate) : null;
    const margin = req.query.margin !== undefined ? Number(req.query.margin) : DEFAULT_MARGIN;
    const pricing = type === "retail" ? req.query.pricing || "margin" : null;

    const category = await Category.findOne({ _id: categoryId, userId: req.userId }).lean();
    if (!category) throw httpError(404, "الفئة غير موجودة");

    const children = category.parent
      ? []
      : await Category.find({ userId: req.userId, parent: category._id }).sort({ name: 1 }).lean();

    const allCategoryIds = [category._id, ...children.map((c) => c._id)];
    const products = await Product.find({ userId: req.userId, categoryId: { $in: allCategoryIds } })
      .sort({ productName: 1 })
      .select("productName wholesalePackagePrice unitsPerPackage currency categoryId retailPrice")
      .lean();

    if (!rate && products.some((p) => p.currency === "USD")) {
      throw httpError(422, "سعر الصرف مطلوب لأنو في منتجات بالدولار");
    }

    // الراوت بيتحقق من الشرائح، هون بس منقرأها
    const tiers = pricing === "tiers" ? parseTiers(req.query.tiers).tiers : null;
    const useDirect = req.query.useDirect === "1";

    let toRow;
    if (type !== "retail") toRow = (p) => wholesaleRow(p, rate);
    else if (pricing === "direct") toRow = (p) => directRow(p, rate);
    else {
      const calc = pricing === "tiers" ? (p) => tiersRow(p, rate, tiers) : (p) => retailRow(p, rate, margin);
      toRow = useDirect ? withDirect(calc, rate) : calc;
    }
    // cost = سعر الجملة للوحدة بالليرة: للعرض بالتطبيق بس (شراء جنب المبيع)، الـ HTML والملفات ما بتطبعه
    if (type === "retail") {
      const priceRow = toRow;
      toRow = (p) => ({ ...priceRow(p), cost: wholesaleRow(p, rate).unitPrice });
    }

    const sectionOf = (cat, title) => ({
      categoryId: cat._id,
      title, // null = منتجات الفئة الأب نفسها (بدون عنوان)
      products: products.filter((p) => p.categoryId.toString() === cat._id.toString()).map(toRow),
    });

    const sections = [sectionOf(category, null), ...children.map((c) => sectionOf(c, c.name))]
      .filter((s) => s.products.length);

    const data = {
      type,
      category: { _id: category._id, name: category.name },
      // الزبون ما بيشوف سعر الصرف. margin بس مع pricing=margin
      ...(type === "retail"
        ? { pricing, ...(pricing === "margin" && { margin }), ...(pricing === "tiers" && { tiers }) }
        : { rate }),
      generatedAt: new Date(),
      total: products.length,
      sections,
    };

    if (format === "html") {
      res.set("Content-Type", "text/html; charset=utf-8");
      return res.status(200).send(renderHtml(data));
    }

    res.status(200).json(data);
  } catch (error) {
    next(error);
  }
};

// ── HTML للطباعة / PDF (التطبيق بيمرّقه لـ expo-print) ──────────────────────
// ما في خطوط خارجية: الجوال بيرسم العربي بخطوطه
const renderHtml = ({ type, category, rate, generatedAt, total, sections }) => {
  const isRetail = type === "retail";
  const date = new Date(generatedAt).toLocaleDateString("en-GB");
  const cols = isRetail ? 3 : 5;
  let n = 0;

  const head = isRetail
    ? `<tr><th>#</th><th>المنتج</th><th class="price">السعر (ل.س)</th></tr>`
    : `<tr><th>#</th><th>المنتج</th><th class="c">العدد</th><th class="price">سعر الطرد</th><th class="price">سعر الوحدة</th></tr>`;

  const rowHtml = (p) =>
    isRetail
      ? `<tr><td class="num">${++n}</td><td>${escapeHtml(p.productName)}</td><td class="price">${p.price == null ? "—" : fmt(p.price)}</td></tr>`
      : `<tr><td class="num">${++n}</td><td>${escapeHtml(p.productName)}</td><td class="c">${fmt(p.unitsPerPackage)}</td><td class="price">${fmt(p.packagePrice)}</td><td class="price">${fmt(p.unitPrice)}</td></tr>`;

  const rows = sections
    .map((s) => (s.title ? `<tr class="section"><td colspan="${cols}">${escapeHtml(s.title)}</td></tr>` : "") + s.products.map(rowHtml).join(""))
    .join("");

  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(category.name)} - ${date}</title>
<style>
  @page { size: A4; margin: 12mm; }
  /* أبيض دايماً: حتى لو الجوال على Dark mode، الطباعة لازم تكون أبيض وأسود */
  :root { color-scheme: only light; }
  * { box-sizing: border-box; }
  html, body { background: #fff; }
  body { font-family: system-ui, "Segoe UI", Tahoma, "Noto Sans Arabic", sans-serif; color: #111; margin: 0; padding: 4px; }
  header { display: flex; justify-content: space-between; align-items: flex-end; border-bottom: 2px solid #111; padding-bottom: 8px; margin-bottom: 10px; }
  h1 { font-size: 24px; margin: 0; }
  .meta { font-size: 14px; text-align: left; line-height: 1.6; }
  .rate { font-size: 18px; font-weight: 700; }
  table { width: 100%; border-collapse: collapse; font-size: ${isRetail ? 18 : 15}px; }
  th { text-align: right; border-bottom: 1.5px solid #111; padding: 6px; font-size: 13px; }
  td { padding: ${isRetail ? 9 : 7}px 6px; border-bottom: 1px solid #ddd; }
  tr { page-break-inside: avoid; }
  tr:nth-child(even) td { background: #f5f5f5; }
  .num { width: 32px; color: #777; font-size: 12px; }
  .c { text-align: center; white-space: nowrap; }
  .price { text-align: left; font-weight: 700; white-space: nowrap; direction: ltr; }
  th.price { direction: rtl; }
  tr.section td { background: #222 !important; color: #fff; font-weight: 700; font-size: 15px; }
  .empty { padding: 30px; text-align: center; color: #777; }
  footer { margin-top: 10px; font-size: 12px; color: #777; }
</style>
</head>
<body>
<header>
  <h1>${escapeHtml(category.name)}</h1>
  <div class="meta">
    ${!isRetail && rate ? `<div class="rate">الدولار: ${fmt(rate)} ل.س</div>` : ""}
    <div>${date}</div>
  </div>
</header>
${total ? `<table><thead>${head}</thead><tbody>${rows}</tbody></table>` : `<div class="empty">ما في منتجات بهالفئة</div>`}
<footer>${total} منتج</footer>
</body>
</html>`;
};
