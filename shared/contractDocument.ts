/** Contract text is user-editable; asset identity/details are captured from authorised server records. */
export type ContractAssetKind = "vehicle" | "machine";
export type ContractAssetRef = { kind: ContractAssetKind; id: number };
export type ContractAssetField = { label: string; value: string | null };
export type ContractAssetOption = ContractAssetRef & {
  projectId: number;
  label: string;
  counterpartyName: string | null;
  fields: ContractAssetField[];
};
export type ContractAssetSnapshot = ContractAssetOption & {
  /** UTC capture instant, not a business natural date. */
  capturedAt: string;
};
export type ContractDocument = {
  version: 1;
  body: string;
  assets: ContractAssetSnapshot[];
};
export const MAX_CONTRACT_ASSETS = 20;
export const MAX_CONTRACT_BODY_LENGTH = 12000;
