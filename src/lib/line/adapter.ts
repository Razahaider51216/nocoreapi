/** Provider boundary only. No unofficial protocol is loaded or enabled. */
export type ReaderStatus='NOT_CONNECTED'|'WAITING_SCAN'|'WAITING_VERIFICATION'|'CONNECTING'|'CONNECTED'|'EXPIRED'|'DISCONNECTED'|'ERROR'|'UNAVAILABLE';
export interface ProviderEvidence {
 provider:string; version:string; authorizationReference:string;
 bankScopedTransport:boolean; verifiedOfficialSenderIds:ReadonlySet<string>;
 testedRealTransactionReference:string;
}
export interface LoginChallenge {
 id:string; qrPayload:string; expiresAt:Date;
}
export interface BankCredit {
 senderMid:string; officialAccountVerified:true; messageId:string;
 bank:string; receivingAccount:string; amountSatang:number; currency:'THB';
 occurredAt:Date; transactionReference?:string;
}
/** Never expose an unrestricted protocol call to frontend or to Payment Engine. */
export interface LineReaderAdapter {
 evidence():Promise<ProviderEvidence>;
 beginLogin(tenantId:string,storeId:string,signal:AbortSignal):Promise<LoginChallenge>;
 loginState(tenantId:string,challengeId:string):Promise<{status:ReaderStatus;pin?:string}>;
 cancelLogin(tenantId:string,challengeId:string):Promise<void>;
 startBankStream(tenantId:string,storeId:string,allowedMids:ReadonlySet<string>,signal:AbortSignal):AsyncIterable<BankCredit>;
 health(tenantId:string,storeId:string):Promise<{status:ReaderStatus;lastSync:Date|null}>;
 disconnect(tenantId:string,storeId:string):Promise<{providerRevoked:boolean;credentialsDeleted:boolean}>;
}
export class ReaderUnavailable extends Error {readonly code='READER_UNAVAILABLE';constructor(){super('An authorized bank-scoped LINE secondary-device provider has not been supplied or validated.');}}
// Deliberately not a successful implementation of the provider interface.
// There is no environment flag which turns an unverified provider into Production.
export function getReaderAdapter():never {throw new ReaderUnavailable();}
const ALLOWED_OPERATIONS=new Set(['beginLogin','loginState','cancelLogin','startBankStream','health','disconnect']);
export function assertReadOnlyOperation(operation:string){if(!ALLOWED_OPERATIONS.has(operation))throw new Error('PROTOCOL_OPERATION_DENIED');}
export function validateProvider(e:ProviderEvidence){
 if(!e.provider||!e.version||!e.authorizationReference||!e.bankScopedTransport||!e.verifiedOfficialSenderIds.size||!e.testedRealTransactionReference)throw new ReaderUnavailable();
}
