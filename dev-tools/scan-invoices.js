// تجربة قراءة الفواتير على صور حقيقية (من الطرفية، مو من السيرفر)
// الاستعمال (من مجلد backend):
//   node dev-tools/scan-invoices.js                      ← كل الصور بـ invoice-samples بالنموذج الافتراضي
//   node dev-tools/scan-invoices.js --model=gemini-3.5-flash-lite
//   node dev-tools/scan-invoices.js --provider=openrouter --model=google/gemma-4-31b-it:free
//   node dev-tools/scan-invoices.js --provider=openrouter     ← أول نموذج بالسلسلة (أو OPENROUTER_MODELS)
//   node dev-tools/scan-invoices.js --provider=chain          ← السلسلة كاملة متل السيرفر (بيطبع مين جاوب)
//   node dev-tools/scan-invoices.js 2.png 6.png          ← صور محددة بس
// --provider: gemini (افتراضي) | openrouter (بدّو OPENROUTER_API_KEY) | chain
// النتائج بتنحفظ بـ dev-tools/invoice-samples/results/<provider>__<model>.json (الشرطة المائلة بالاسم بتصير _)
import "dotenv/config";
import { readdir, readFile, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { scanInvoice, scanInvoiceWithFallback, defaultModel } from "../utils/invoiceScan.js";
import { buildChain } from "../utils/invoiceChain.js";
import { checkInvoice, checkLine } from "../utils/invoiceCheck.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const samplesDir = path.join(here, "invoice-samples");

const MIME = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp" };

const args = process.argv.slice(2);
const provider = args.find((a) => a.startsWith("--provider="))?.slice(11) || "gemini";
if (!["gemini", "openrouter", "chain"].includes(provider)) {
  console.error(`--provider لازم يكون gemini أو openrouter أو chain (مو "${provider}")`);
  process.exit(1);
}
if (provider === "openrouter" && !process.env.OPENROUTER_API_KEY) {
  console.error("OPENROUTER_API_KEY ناقص بـ backend/.env");
  process.exit(1);
}
const defaultFor = () =>
  provider === "openrouter"
    ? buildChain({ OPENROUTER_API_KEY: "x", OPENROUTER_MODELS: process.env.OPENROUTER_MODELS }).find((s) => s.provider === "openrouter").model
    : provider === "chain"
      ? "chain"
      : defaultModel();
const model = args.find((a) => a.startsWith("--model="))?.slice(8) || defaultFor();
let files = args.filter((a) => !a.startsWith("--"));
if (files.length === 0) {
  files = (await readdir(samplesDir)).filter((f) => MIME[path.extname(f).toLowerCase()]).sort();
}

const mark = (ok) => (ok === true ? "✓" : ok === false ? "✗" : "-");

console.log(`\nالمزوّد: ${provider} — النموذج: ${model} — عدد الصور: ${files.length}\n`);
const all = [];
let totalIn = 0;
let totalOut = 0;

for (const file of files) {
  const buffer = await readFile(path.join(samplesDir, file));
  const mimeType = MIME[path.extname(file).toLowerCase()];
  const started = Date.now();
  try {
    const { result, usage, model: answeredBy } =
      provider === "chain"
        ? await scanInvoiceWithFallback({ buffer, mimeType })
        : await scanInvoice({ buffer, mimeType, model, provider });
    const seconds = ((Date.now() - started) / 1000).toFixed(1);
    const check = checkInvoice(result);
    totalIn += usage?.promptTokenCount ?? 0;
    totalOut += (usage?.candidatesTokenCount ?? 0) + (usage?.thoughtsTokenCount ?? 0);

    console.log(`━━━ ${file} — ${result.supplier ?? "؟"} — ${result.currency} — ${seconds}s — جاوب: ${answeredBy}`);
    console.table(
      result.lines.map((l) => ({
        الاسم: l.name,
        الكمية: l.quantity,
        الوحدة: l.unit,
        السعر: l.packagePrice,
        الإجمالي: l.total,
        "قطع/وحدة": l.unitsPerPackage,
        ثقة: l.confidence,
        حساب: mark(checkLine(l)),
      }))
    );
    console.log(
      `مجموع السطور ${check.linesSum} — مجموع الفاتورة ${check.invoiceTotal ?? "؟"} ${mark(check.totalMatches)}\n`
    );
    all.push({ file, seconds: Number(seconds), answeredBy, usage, check, result });
  } catch (err) {
    console.log(`━━━ ${file} — فشل: ${err.message}\n`);
    all.push({ file, error: err.message, data: err.data });
  }
}

console.log(`التوكنز: دخل ${totalIn} — طلع ${totalOut}`);

const outDir = path.join(samplesDir, "results");
await mkdir(outDir, { recursive: true });
const outFile = path.join(outDir, `${provider}__${model.replace(/[\\/:]/g, "_")}.json`);
await writeFile(outFile, JSON.stringify(all, null, 2));
console.log(`النتائج انحفظت: ${path.relative(process.cwd(), outFile)}`);
