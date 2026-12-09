// What the assistant "finds" in the browser preview: a photo of things on a
// desk and a receipt, with boxes placed by hand. Nothing here talks to an AI.
//
// The desk photo is by Vadim Sherbakov on Unsplash (Unsplash License), made
// smaller. The receipt is made up, from a shop that doesn't exist.

import type { Detail, PhotoBox, ScanKind } from "../types";
import flatlay from "./flatlay.jpg";
import receipt from "./receipt.jpg";

export interface StandIn {
  name: string;
  /** In percent of the photo, as placed by hand. */
  box: PhotoBox;
  details: Detail[];
  price: number | null;
  priceSeen?: boolean;
  tag: string | null;
  /** Room, then furniture. */
  place: string[];
  placeWhy: string;
  sure: 1 | 2 | 3;
  ask?: string;
  leaveOut?: boolean;
}

export interface StandInPhoto {
  photo: string;
  width: number;
  height: number;
  title: string;
  kind: ScanKind;
  shop: string | null;
  boughtOn: string | null;
  found: StandIn[];
}

const seen = (label: string, value: string): Detail => ({ label, value, seen: true });
const guess = (label: string, value: string): Detail => ({ label, value, seen: false });

const DESK_FOUND: StandIn[] = [
  {
    name: "Zip wallet",
    box: { x: 5.5, y: 17.3, w: 20.5, h: 24.8 },
    details: [seen("Material", "Black leather")],
    price: 45,
    tag: "Accessories",
    place: ["Bedroom", "Wardrobe"],
    placeWhy: "Where accessories are kept",
    sure: 3,
  },
  {
    name: "Aviator sunglasses",
    box: { x: 27.8, y: 15.3, w: 8.4, h: 31 },
    details: [seen("Brand", "Ray-Ban"), guess("Model", "Aviator Classic")],
    price: 150,
    tag: "Accessories",
    place: ["Bedroom", "Wardrobe"],
    placeWhy: "Where accessories are kept",
    sure: 3,
  },
  {
    name: "Bow tie",
    box: { x: 40.5, y: 17.4, w: 18, h: 13.6 },
    details: [seen("Colour", "Grey herringbone"), guess("Material", "Tweed")],
    price: 25,
    tag: "Clothing",
    place: ["Bedroom", "Wardrobe"],
    placeWhy: "Where clothes are kept",
    sure: 2,
  },
  {
    name: "Mechanical pencil",
    box: { x: 39, y: 35.6, w: 22.2, h: 4.2 },
    details: [],
    price: 8,
    tag: "Office",
    place: ["Office", "Desk"],
    placeWhy: "Where pens usually go",
    sure: 2,
    ask: "Small and cheap. Leave it out?",
    leaveOut: true,
  },
  {
    name: "Red case",
    box: { x: 41.6, y: 41.4, w: 12.6, h: 5.2 },
    details: [],
    price: null,
    tag: null,
    place: ["Office", "Desk"],
    placeWhy: "Where the photo was taken",
    sure: 1,
    ask: "A lighter, a USB stick or a lipstick?",
  },
  {
    name: "Notebook cover",
    box: { x: 63.7, y: 15.3, w: 26.4, h: 20.8 },
    details: [seen("Material", "Grey leather")],
    price: 35,
    tag: "Office",
    place: ["Office", "Desk"],
    placeWhy: "Where the photo was taken",
    sure: 2,
  },
  {
    name: "Card sleeve",
    box: { x: 6.4, y: 48.2, w: 13.4, h: 33 },
    details: [seen("Material", "Grey felt, leather strap")],
    price: 30,
    tag: "Accessories",
    place: ["Bedroom", "Wardrobe"],
    placeWhy: "Where accessories are kept",
    sure: 2,
  },
  {
    name: "Smartphone",
    box: { x: 26.4, y: 51, w: 9.6, h: 29.4 },
    details: [guess("Brand", "Apple"), guess("Model", "iPhone 5s")],
    price: null,
    tag: "Electronics",
    place: ["Office", "Desk"],
    placeWhy: "Where electronics are kept",
    sure: 2,
  },
  {
    name: "Wristwatch",
    box: { x: 41.6, y: 52.8, w: 6.6, h: 25 },
    details: [seen("Brand", "Longines"), guess("Model", "La Grande Classique")],
    price: 1250,
    tag: "Jewellery",
    place: ["Bedroom"],
    placeWhy: "Where the photo was taken",
    sure: 3,
  },
  {
    name: "Reading glasses",
    box: { x: 54.6, y: 46.3, w: 7, h: 32 },
    details: [seen("Frame", "Black acetate")],
    price: 180,
    tag: "Accessories",
    place: ["Bedroom"],
    placeWhy: "Where the photo was taken",
    sure: 3,
  },
  {
    name: "Over-ear headphones",
    box: { x: 67.8, y: 38.3, w: 22.8, h: 54 },
    details: [guess("Brand", "Marshall"), guess("Model", "Major II")],
    price: 99,
    tag: "Electronics",
    place: ["Office", "Desk"],
    placeWhy: "Where electronics are kept",
    sure: 2,
  },
];

export const DESK: StandInPhoto = {
  photo: flatlay,
  width: 1500,
  height: 987,
  title: "Things on a desk",
  kind: "things",
  shop: null,
  boughtOn: null,
  found: DESK_FOUND,
};

export const RECEIPT: StandInPhoto = {
  photo: receipt,
  width: 1100,
  height: 1400,
  title: "Receipt from Northgate",
  kind: "receipt",
  shop: "Northgate",
  boughtOn: "2026-11-28",
  found: [
    {
      name: "Kettle",
      box: { x: 25.1, y: 34.5, w: 49.2, h: 4.9 },
      details: [seen("Brand", "Halden"), seen("Model", "HK-170"), seen("Serial number", "K7Q2-88415"), seen("Size", "1.7 L")],
      price: 39.99,
      priceSeen: true,
      tag: "Kitchen",
      place: ["Kitchen", "Counter"],
      placeWhy: "Where kettles usually go",
      sure: 3,
    },
    {
      name: "Bluetooth speaker",
      box: { x: 25.2, y: 38.7, w: 49.2, h: 4.9 },
      details: [seen("Brand", "Soundwell"), seen("Model", "Go 2"), seen("Colour", "Grey")],
      price: 59,
      priceSeen: true,
      tag: "Electronics",
      place: ["Living room"],
      placeWhy: "Where speakers usually go",
      sure: 3,
    },
    {
      name: "Desk lamp",
      box: { x: 25.3, y: 42.8, w: 49.2, h: 4.9 },
      details: [seen("Brand", "Lumo"), seen("Model", "Arc"), seen("Colour", "Black")],
      price: 34.5,
      priceSeen: true,
      tag: "Lighting",
      place: ["Office", "Desk"],
      placeWhy: "Where desk lamps go",
      sure: 3,
    },
    {
      name: "HDMI cable",
      box: { x: 25.4, y: 46.9, w: 49.2, h: 3.5 },
      details: [seen("Length", "2 m")],
      price: 8.99,
      priceSeen: true,
      tag: "Electronics",
      place: ["Office", "Bookshelf", "Cables box"],
      placeWhy: "Where cables are kept",
      sure: 3,
      leaveOut: true,
    },
    {
      name: "AA batteries",
      box: { x: 25.5, y: 49.6, w: 49.2, h: 3.5 },
      details: [seen("Count", "8")],
      price: 6.49,
      priceSeen: true,
      tag: "Electronics",
      place: ["Kitchen", "Pantry"],
      placeWhy: "Used up, so usually left out",
      sure: 3,
      leaveOut: true,
    },
  ],
};

/** The stand-in a scanned file "shows": the receipt for one named like a receipt. */
export function standInFor(fileName: string): StandInPhoto {
  return /receipt|invoice/i.test(fileName) ? RECEIPT : DESK;
}

/** Cuts a thing out of the photo the way the app crops an item's photo: with room around it, at 4:3. */
export async function crop(photo: string, box: PhotoBox | null): Promise<string> {
  const image = new Image();
  image.src = photo;
  await image.decode();
  const { naturalWidth: w, naturalHeight: h } = image;
  const b = box ?? { x: 0, y: 0, w: 1, h: 1 };
  const pw = Math.min(Math.max(b.w * w * 1.2, b.w * w + 16), w);
  const ph = Math.min(Math.max(b.h * h * 1.2, b.h * h + 16), h);
  const [cw, ch] = pw < (ph * 4) / 3 ? [Math.min((ph * 4) / 3, w), ph] : [pw, Math.min((pw * 3) / 4, h)];
  const left = Math.min(Math.max((b.x + b.w / 2) * w - cw / 2, 0), w - cw);
  const top = Math.min(Math.max((b.y + b.h / 2) * h - ch / 2, 0), h - ch);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(cw);
  canvas.height = Math.round(ch);
  canvas.getContext("2d")!.drawImage(image, left, top, cw, ch, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.88);
}
