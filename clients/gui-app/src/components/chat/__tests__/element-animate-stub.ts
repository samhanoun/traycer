/**
 * jsdom has no `Element.prototype.animate`, which the rows closing into an old
 * chat's fold call when the fold arrives in front of a reader at the end. This
 * gives that call somewhere to land, and returns what puts jsdom back as it was.
 */
export function stubElementAnimate(): () => void {
  const original = Object.getOwnPropertyDescriptor(
    Element.prototype,
    "animate",
  );
  Object.defineProperty(Element.prototype, "animate", {
    configurable: true,
    writable: true,
    value: () => ({ cancel: () => undefined }),
  });
  return () => {
    if (original === undefined) {
      Reflect.deleteProperty(Element.prototype, "animate");
    } else {
      Object.defineProperty(Element.prototype, "animate", original);
    }
  };
}
