import { initializeApp, type FirebaseApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut, type Auth } from 'firebase/auth';
import {
  getFirestore,
  doc,
  getDocFromServer,
  collection,
  addDoc,
  getDocs,
  query,
  where,
  orderBy,
  limit,
  serverTimestamp,
  type Firestore,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

let app: FirebaseApp | null = null;
let db: Firestore | null = null;
let auth: Auth | null = null;

try {
  app = initializeApp(firebaseConfig);
  db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
  auth = getAuth(app);
} catch (error) {
  console.error('Firebase initialization failed:', error);
}

export { app, db, auth };

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth?.currentUser?.uid,
      email: auth?.currentUser?.email,
      emailVerified: auth?.currentUser?.emailVerified,
      isAnonymous: auth?.currentUser?.isAnonymous,
      tenantId: auth?.currentUser?.tenantId,
      providerInfo:
        auth?.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testConnection(): Promise<boolean> {
  if (!db) return false;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
      return false;
    }
    // Permission denied on default-deny test doc is expected and confirms server connectivity
    return true;
  }
}

export async function signInWithGoogle() {
  if (!auth) throw new Error('Authentication service unavailable.');
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const cred = await signInWithPopup(auth, provider);
  return cred.user;
}

export async function signOutUser() {
  if (!auth) return;
  await signOut(auth);
}

export async function savePredictionToFirestore(payload: {
  orgId: string;
  datasetId: string;
  textMasked: string;
  sentiment: 'Positive' | 'Negative' | 'Neutral' | 'Mixed';
  confidence: number;
  primaryEmotion: string;
  modelVersion: string;
  injectionBlocked: boolean;
  piiMaskedCount: number;
}): Promise<string | null> {
  if (!db || !auth?.currentUser) return null;
  const path = 'predictions';
  try {
    const safeText = payload.textMasked.slice(0, 2000) || '[empty]';
    const ref = await addDoc(collection(db, path), {
      ownerId: auth.currentUser.uid,
      orgId: payload.orgId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128),
      datasetId: payload.datasetId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128),
      textMasked: safeText,
      sentiment: payload.sentiment,
      confidence: Math.max(0, Math.min(1, Number(payload.confidence) || 0)),
      primaryEmotion: payload.primaryEmotion.slice(0, 32),
      modelVersion: payload.modelVersion.slice(0, 64),
      injectionBlocked: Boolean(payload.injectionBlocked),
      piiMaskedCount: Math.max(0, Math.min(500, Math.floor(payload.piiMaskedCount))),
      createdAt: serverTimestamp(),
    });
    return ref.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function appendAuditLogToFirestore(payload: {
  orgId: string;
  action: string;
  resource: string;
  decision: 'ALLOW' | 'DENY';
  outcome: 'SUCCESS' | 'FAILURE' | 'BLOCKED';
  reason: string;
}): Promise<void> {
  if (!db || !auth?.currentUser) return;
  const path = 'audit_logs';
  try {
    await addDoc(collection(db, path), {
      actorId: auth.currentUser.uid,
      orgId: payload.orgId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128),
      action: payload.action.slice(0, 100),
      resource: payload.resource.slice(0, 180),
      decision: payload.decision,
      outcome: payload.outcome,
      reason: payload.reason.slice(0, 300),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function loadUserPredictions(maxItems = 25) {
  if (!db || !auth?.currentUser) return [];
  const path = 'predictions';
  try {
    const q = query(
      collection(db, path),
      where('ownerId', '==', auth.currentUser.uid),
      orderBy('createdAt', 'desc'),
      limit(maxItems),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}
