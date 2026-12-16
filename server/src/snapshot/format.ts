/**
 * Formato de la copia diaria de la web pública. El esquema (validado con Zod) vive
 * en shared/ porque lo usan el servidor (al generarla) y la web (al cargarla).
 */
export { emptyDir, parseSnapshot, snapshotPricesAt, SnapshotSchema } from '@rocio/shared/snapshot';
export type { Snapshot, SnapshotDir, SnapshotLeg } from '@rocio/shared/snapshot';
