// Remove repeated tags (case-insensitive). A word already shown as
// a skill, for example "System Design", is not shown again as an
// interest on the same peer card or profile.
export function uniqueTags(list, exclude = []) {
  const seen = new Set(
    (exclude || []).map((item) => String(item).trim().toLowerCase())
  );
  const result = [];
  (list || []).forEach((item) => {
    const key = String(item).trim().toLowerCase();
    if (!key || seen.has(key)) return;
    seen.add(key);
    result.push(item);
  });
  return result;
}
