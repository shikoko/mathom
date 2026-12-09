// A few more things in the browser preview, with photos, so the widgets that
// show photos have some. The photos are crops of the desk photo the assistant
// preview scans (Vadim Sherbakov on Unsplash, Unsplash License).

import headphones from "./things/headphones.jpg";
import phone from "./things/phone.jpg";
import wallet from "./things/wallet.jpg";
import watch from "./things/watch.jpg";

export interface PreviewThing {
  name: string;
  /** Room, then furniture, as in the sample home. */
  place: string;
  price: number;
  /** Days before today. */
  bought: number;
  added: number;
  /** Days after today. */
  warranty?: number;
  tags: string[];
  photo: string;
  receipt?: boolean;
}

export const THINGS: PreviewThing[] = [
  { name: "Over-ear headphones", place: "Office/Desk", price: 249, bought: 300, added: 20, warranty: 430, tags: ["Electronics", "Audio"], photo: headphones, receipt: true },
  { name: "Wristwatch", place: "Bedroom/Wardrobe", price: 680, bought: 900, added: 16, warranty: 190, tags: ["Accessories"], photo: watch },
  { name: "Zip wallet", place: "Bedroom/Wardrobe", price: 45, bought: 400, added: 12, tags: ["Accessories"], photo: wallet },
  { name: "Smartphone", place: "Office/Desk", price: 799, bought: 200, added: 8, warranty: 165, tags: ["Electronics"], photo: phone, receipt: true },
];

/** Sample things that come with their receipt in the preview. */
export const WITH_RECEIPTS = ["Laptop", "Espresso machine", "Road bike"];
