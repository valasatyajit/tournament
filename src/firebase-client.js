import { initializeApp, getApps, getApp } from 'https://www.gstatic.com/firebasejs/11.4.0/firebase-app.js';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
} from 'https://www.gstatic.com/firebasejs/11.4.0/firebase-auth.js';
import {
  getFirestore,
  collection,
  doc,
  getDocFromServer,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'https://www.gstatic.com/firebasejs/11.4.0/firebase-firestore.js';
import {
  getStorage,
  ref,
  uploadBytes,
  getDownloadURL,
  getBlob,
} from 'https://www.gstatic.com/firebasejs/11.4.0/firebase-storage.js';
import {
  validateSquadDetails,
  validateScreenshotFile,
  buildStoragePath,
  buildStorageCanonicalUrl,
  buildRegistrationPayload,
  generateRegistrationId,
  getDownloadFilename,
} from './registration-helpers.js';

export const OperationType = Object.freeze({
  CREATE: 'create',
  UPDATE: 'update',
  DELETE: 'delete',
  LIST: 'list',
  GET: 'get',
  WRITE: 'write',
});

const cfg = await fetch('/firebase-applet-config.json').then((r) => {
  if (!r.ok) {
    throw new Error('Could not load Firebase configuration.');
  }
  return r.json();
});

const app = getApps().length ? getApp() : initializeApp(cfg);
export const db = getFirestore(app, cfg.firestoreDatabaseId);
export const auth = getAuth(app);
export const storage = getStorage(app);
const googleProvider = new GoogleAuthProvider();

export function handleFirestoreError(error, operationType, path) {
  const errInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid ?? null,
      email: auth.currentUser?.email ?? null,
      emailVerified: auth.currentUser?.emailVerified ?? null,
      isAnonymous: auth.currentUser?.isAnonymous ?? null,
      tenantId: auth.currentUser?.tenantId ?? null,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

if (typeof window !== 'undefined') {
  testConnection();
}

export async function submitSquadRegistration(squadDetails, screenshotFile = null) {
  const squadCheck = validateSquadDetails(squadDetails);
  if (!squadCheck.valid) {
    throw new Error(squadCheck.error);
  }

  const registrationId = generateRegistrationId();
  let screenshotUrl = '';
  let storagePath = '';

  if (screenshotFile) {
    const fileCheck = validateScreenshotFile(screenshotFile);
    if (!fileCheck.valid) {
      throw new Error(fileCheck.error);
    }

    storagePath = buildStoragePath(registrationId, screenshotFile.name, fileCheck.mimeType);
    const storageRef = ref(storage, storagePath);

    try {
      await uploadBytes(storageRef, screenshotFile, {
        contentType: fileCheck.mimeType,
        customMetadata: {
          registrationId,
          squadName: squadCheck.data.squadName,
        },
      });
    } catch (storageError) {
      const code = storageError && typeof storageError === 'object' ? storageError.code : '';
      console.error('Firebase Storage upload failed:', storageError);
      if (code === 'storage/unauthorized') {
        throw new Error('Firebase Storage upload was denied by security rules. Ensure storage.rules are deployed.');
      }
      throw new Error(
        'Could not upload screenshot to Firebase Storage. Ensure Firebase Storage is enabled for this project.'
      );
    }

    try {
      screenshotUrl = await getDownloadURL(storageRef);
    } catch {
      screenshotUrl = buildStorageCanonicalUrl(cfg.storageBucket, storagePath);
    }
  }

  const built = buildRegistrationPayload({
    registrationId,
    squadInput: squadCheck.data,
    screenshotUrl,
    storagePath,
    createdAtValue: serverTimestamp(),
  });

  if (!built.ok) {
    throw new Error(built.error);
  }

  const docPath = `registrations/${registrationId}`;
  try {
    await setDoc(doc(db, 'registrations', registrationId), built.payload);
    return {
      registrationId,
      squadName: built.payload.squadName,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, docPath);
  }
}

export function watchOrganizerAuth(callback) {
  return onAuthStateChanged(auth, callback);
}

export async function signInOrganizer() {
  return signInWithPopup(auth, googleProvider);
}

export async function signOutOrganizer() {
  return signOut(auth);
}

export async function fetchOrganizerRegistrations() {
  const path = 'registrations';
  try {
    const q = query(
      collection(db, path),
      orderBy('createdAt', 'desc'),
      limit(50)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function resolveAdminScreenshotUrl(item) {
  if (item?.storagePath) {
    try {
      return await getDownloadURL(ref(storage, item.storagePath));
    } catch {
      return item.screenshotUrl || '';
    }
  }
  if (item?.screenshotUrl) {
    return item.screenshotUrl;
  }
  if (typeof item?.paymentPhoto === 'string' && item.paymentPhoto.startsWith('data:image/')) {
    return item.paymentPhoto;
  }
  return '';
}

export async function downloadAdminScreenshot(item, resolvedUrl = '') {
  const regId = item?.registrationId || item?.id || 'reg';
  const filename = getDownloadFilename(regId, item?.storagePath, item?.squadName);

  let blob;
  if (item?.storagePath) {
    try {
      blob = await getBlob(ref(storage, item.storagePath));
    } catch {
      blob = null;
    }
  }

  if (!blob) {
    const url = resolvedUrl || (await resolveAdminScreenshotUrl(item));
    if (!url) {
      throw new Error('No screenshot available to download.');
    }
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error('Unable to download screenshot.');
    }
    blob = await response.blob();
  }

  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
}

export async function updateRegistrationStatus(registrationId, status) {
  const docPath = `registrations/${registrationId}`;
  try {
    await updateDoc(doc(db, 'registrations', registrationId), { status });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, docPath);
  }
}
