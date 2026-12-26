/** What to call a place, or a part of one. */
export const nameOf = ({ name }: { name: string | undefined }, hasPosition: boolean) =>
  name ?? (hasPosition ? "Unnamed place" : "Place not recorded");
