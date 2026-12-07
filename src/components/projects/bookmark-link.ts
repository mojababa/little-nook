// Links straight to a part's bookmark on its project's page: the row it is
// on carries its anchor, and the page scrolls there when it opens.

const prefix = "bookmark-";

/** The anchor of the row the part instance `partId` is bookmarked on. */
export function bookmarkAnchor(partId: string): string {
  return `${prefix}${partId}`;
}

/** The project page, scrolled to the bookmark of its part `partId`. */
export function bookmarkHref(projectId: string, partId: string): string {
  return `/projects/${projectId}#${bookmarkAnchor(partId)}`;
}

/** Whether the anchor `id` is a bookmark's. */
export function isBookmarkAnchor(id: string): boolean {
  return id.startsWith(prefix);
}
