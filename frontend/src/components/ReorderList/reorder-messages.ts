import { createContext } from 'react';

/** The words a screen reader hears while an item is picked up and moved. */
export type ReorderMessages = {
  instructions: string;
  pickedUp: (position: number, total: number) => string;
  movedTo: (position: number, total: number) => string;
  droppedAt: (position: number, total: number) => string;
  cancelled: string;
};

/** The app gives the words in its language; without them the library's own English applies. */
export const ReorderMessagesContext = createContext<ReorderMessages | undefined>(undefined);
