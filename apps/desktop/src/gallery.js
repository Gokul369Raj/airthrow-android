const DAY_MS = 86400000;
const SECOND_MS = 1000000000000;

export function galleryTimestamp(photo) {
  const raw = Number(photo?.date ?? photo?.dateAdded ?? photo?.dateTaken ?? 0);
  if (!Number.isFinite(raw) || raw <= 0) return 0;
  return raw < SECOND_MS ? raw * 1000 : raw;
}

export function formatGalleryDay(timestamp, now = Date.now()) {
  if (!Number.isFinite(timestamp) || timestamp <= 0) return "Recent";
  const date = new Date(timestamp);
  const current = new Date(now);
  if (Number.isNaN(date.getTime())) return "Recent";
  const startOfDay = (value) =>
    new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime();
  const days = Math.round(
    (startOfDay(current) - startOfDay(date)) / DAY_MS,
  );
  if (days === 0) return "Today";
  if (days === 1) return "Yesterday";
  const options =
    date.getFullYear() === current.getFullYear()
      ? { month: "short", day: "numeric" }
      : { month: "short", day: "numeric", year: "numeric" };
  try {
    return new Intl.DateTimeFormat(undefined, options).format(date);
  } catch {
    return date.toDateString();
  }
}

export function groupGalleryPhotos(photos, now = Date.now()) {
  const groups = new Map();
  for (const photo of Array.isArray(photos) ? photos : []) {
    const timestamp = galleryTimestamp(photo);
    const date = timestamp > 0 ? new Date(timestamp) : null;
    const key =
      date && !Number.isNaN(date.getTime())
        ? `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`
        : "unknown";
    let group = groups.get(key);
    if (!group) {
      group = {
        key,
        timestamp,
        label: formatGalleryDay(timestamp, now),
        photos: [],
      };
      groups.set(key, group);
    }
    group.photos.push(photo);
  }
  return [...groups.values()].sort((a, b) => b.timestamp - a.timestamp);
}

export function formatPhotoCount(count) {
  const safe = Number.isFinite(count) && count > 0 ? Math.floor(count) : 0;
  return `${safe} ${safe === 1 ? "photo" : "photos"}`;
}
