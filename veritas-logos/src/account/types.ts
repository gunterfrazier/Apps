/** What the website's account file (dist/account.js) offers the app. The app imports only these types. */
import type { FamilyProfile, FamilySettings } from "../core/family";

/** A store of documents, as the page's private database in Claude and the website's accounts both provide. */
export interface CloudCollection {
  get(): Promise<{ docs: { id: string; data(): any }[] }>;
  doc(id: string): { set(value: unknown): Promise<unknown>; delete(): Promise<unknown> };
  /** Several writes in as few requests as possible, where the store can do that. */
  setMany?(entries: [string, unknown][]): Promise<unknown>;
  deleteMany?(ids: string[]): Promise<unknown>;
}

export interface AccountConfig { url: string; key: string; redirectTo: string }
export interface AccountUser { id: string; email: string; providers: string[]; createdAt?: string }
/** Which ways of signing in the site has switched on, read from the account service's public settings. */
export interface SignInMethods { google: boolean; email: boolean; signup: boolean; confirmEmail: boolean; passkeys: boolean }
/** A guide shared by short link. */
export interface SharedGuideRow { code: string; title: string; guideId: string; withNotes: boolean; createdAt: string }
export interface AccountPasskey { id: string; friendly_name?: string; created_at: string }

export interface AccountApi {
  /** Settles once any sign-in the address carried back (from Google or an email link) has been handled. */
  ready: Promise<{ user: AccountUser | null; error: string }>;
  onChange(listener: (user: AccountUser | null) => void): () => void;
  user(): AccountUser | null;
  methods(): Promise<SignInMethods>;
  collection: CloudCollection;
  family: {
    list(owner: string): Promise<FamilyProfile[]>;
    get(owner: string, id: string): Promise<FamilyProfile | null>;
    save(owner: string, settings: FamilySettings, id?: string): Promise<FamilyProfile>;
    remove(owner: string, id: string): Promise<void>;
  };
  /** Short share links: copies of guides kept on the server under a short code, readable by anyone with it. */
  shares: {
    create(code: string, title: string, guide: unknown, withNotes: boolean): Promise<void>;
    list(): Promise<SharedGuideRow[]>;
    remove(code: string): Promise<void>;
  };
  sendCode(email: string, create?: boolean): Promise<void>;
  verifyCode(email: string, code: string, purpose?: "signin" | "signup" | "reset"): Promise<AccountUser | null>;
  google(returnHash: string): Promise<void>;
  /** Sends the code that confirms a new password account's email again. */
  resendConfirmation(email: string): Promise<void>;
  signUp(email: string, password: string): Promise<{ user: AccountUser | null; needsCode: boolean }>;
  signInWithPassword(email: string, password: string): Promise<AccountUser | null>;
  signInWithPasskey(signal: AbortSignal): Promise<AccountUser | null>;
  registerPasskey(signal: AbortSignal): Promise<void>;
  listPasskeys(): Promise<AccountPasskey[]>;
  removePasskey(id: string): Promise<void>;
  sendResetCode(email: string): Promise<void>;
  setPassword(password: string): Promise<void>;
  signOut(): Promise<void>;
  deleteAccount(): Promise<void>;
}

export type AccountModule = { createAccount(config: AccountConfig): AccountApi; friendlyError(e: unknown): string };
