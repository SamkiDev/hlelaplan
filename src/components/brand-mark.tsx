/** Supplied raster concept, with its original transparent clear space intact. */
export function BrandMark({ size = 56 }: { size?: number }) {
  // The editable wordmark beside this image supplies its accessible name.
  // eslint-disable-next-line @next/next/no-img-element
  return <img className="brand-mark" src="/brand/hlelaplan-mark.png" width={size} height={size} alt="" aria-hidden="true" />;
}
