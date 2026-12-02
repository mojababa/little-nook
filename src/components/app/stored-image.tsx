import type { ComponentProps } from "react";

import { fileUrl } from "@/lib/files";

/**
 * One of the workspace's stored images. It is served by the app's file
 * route, which redirects to storage, so next/image can't optimise it.
 */
export function StoredImage({
  fileId,
  alt,
  ...props
}: Omit<ComponentProps<"img">, "src" | "alt"> & {
  fileId: string;
  /** Empty when the image only decorates what is next to it. */
  alt: string;
}) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={fileUrl(fileId)} alt={alt} {...props} />;
}
