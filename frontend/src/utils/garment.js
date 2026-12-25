const GARMENT_OVERRIDES = {
  tshirt: "T-shirt",
  "t-shirt": "T-shirt",
  tee: "T-shirt",
  tank: "Tank top",
};

const ROLE_LABELS = {
  top: "Top",
  bottom: "Bottom",
  shoes: "Shoes",
  accessory: "Accessory",
  outerwear: "Outerwear",
  "one-piece": "One-piece",
};

// Head-to-toe order for showing an outfit
export const ROLE_ORDER = ["outerwear", "top", "bottom", "shoes", "accessory", "one-piece"];

export const OCCASIONS = ["Casual", "Work", "Date night", "Party", "Gym"];

function capitalize(text) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function humanizeGarmentType(raw) {
  if (!raw) return "Garment";
  const normalized = raw.toLowerCase().replace(/_/g, " ").trim();
  return GARMENT_OVERRIDES[normalized.replace(/\s+/g, "")] || capitalize(normalized);
}

export function humanizeRole(role) {
  if (!role) return "";
  return ROLE_LABELS[role] || capitalize(role);
}

export function humanizeOccasion(raw) {
  return raw ? capitalize(raw) : "Occasion";
}

export function sortByRole(items) {
  const rank = (role) => {
    const index = ROLE_ORDER.indexOf(role);
    return index === -1 ? ROLE_ORDER.length : index;
  };
  return [...items].sort((a, b) => rank(a.role) - rank(b.role));
}
