// Deleting a place, after asking first when other places or items are in it.

import { api, type Place } from "./api";
import { app } from "./app.svelte";
import { whatGoes } from "./placeDeletes";

/** A delete waiting for an answer: the place, what goes with it, and how to answer. */
export interface Asking {
  place: Place;
  what: string;
  answer: (yes: boolean) => void;
}

class Deleting {
  /** The question on screen, if any. DeleteAsk shows it. */
  asking = $state.raw<Asking | null>(null);
}

export const deleting = new Deleting();

/**
 * Deletes a place. When places or items are in it, it asks first and says
 * what goes with it and that the items stay. True once it's gone; false
 * when kept, or when deleting failed (which is said in a toast).
 */
export async function deletePlace(place: Place, places: Place[]): Promise<boolean> {
  const what = whatGoes(place, places);
  if (what) {
    deleting.asking?.answer(false);
    const yes = await new Promise<boolean>((answer) => {
      const asking = { place, what, answer: (yes: boolean) => answered(asking, yes, answer) };
      deleting.asking = asking;
    });
    if (!yes) return false;
  }
  try {
    await api.deletePlace(place.id);
    return true;
  } catch (error) {
    app.fail(error);
    return false;
  }
}

/** Takes the question away, unless another has taken its spot, and passes the answer on. */
function answered(asking: Asking, yes: boolean, answer: (yes: boolean) => void) {
  if (deleting.asking === asking) deleting.asking = null;
  answer(yes);
}
