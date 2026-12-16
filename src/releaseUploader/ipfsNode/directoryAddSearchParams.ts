/**
 * Query for adding a directory to a Kubo node.
 *
 * By default Kubo answers with one line per file while the body is still
 * uploading. A reverse proxy such as nginx stops forwarding the body once the
 * response has started, so the upload stalls as soon as the node falls behind.
 * With `silent` Kubo answers once, at the end, with the directories only: the
 * last line is still the root.
 *
 * Only for directories: for a single file Kubo then answers with an empty body.
 */
export const directoryAddSearchParams = { silent: true } as const;
