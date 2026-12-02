// تأكيد السعر: حفظ بلا أي تغيير بالسعر (confirmPrice: true) بيجدّد تاريخ السعر (latestWholeprice)
// ليدل إنو السعر لسا صح، بلا سجل أسعار. إذا السعر تغيّر فعلاً التاريخ بيتجدّد لحاله فما في شي نعمله
export const confirmsPrice = (changes, priceChanged) => changes.confirmPrice === true && !priceChanged;
