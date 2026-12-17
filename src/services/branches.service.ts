import { deleteApp, initializeApp, type FirebaseApp } from "firebase/app";
import {
  connectAuthEmulator,
  createUserWithEmailAndPassword,
  deleteUser,
  getAuth,
  signOut as firebaseSignOut,
  type Auth,
  type User,
} from "firebase/auth";
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type DocumentReference,
} from "firebase/firestore";
import { getClientEnv } from "@/lib/env";
import { getFirestoreDb } from "@/lib/firebase/client";
import { mapAuthErrorToMessage } from "@/lib/auth/auth-errors";
import {
  createBranchManagerSchema,
  updateBranchManagerSchema,
  type CreateBranchManagerInput,
  type UpdateBranchManagerInput,
} from "@/lib/validators/auth";
import { branchInputSchema, type BranchInput } from "@/lib/validators/branch";
import type { UserProfile } from "@/types/auth";
import type { Branch } from "@/types/branch";
import type { UnitType } from "@/types/inventory";

function toIsoDate(value: unknown): string | null {
  if (value instanceof Timestamp) {
    return value.toDate().toISOString();
  }
  if (typeof value === "string" && value.trim().length > 0) {
    return value;
  }
  return null;
}

function mapBranchDoc(id: string, data: Record<string, unknown>): Branch {
  return {
    id,
    name: typeof data.name === "string" ? data.name : "",
    code: typeof data.code === "string" ? data.code : "",
    address: typeof data.address === "string" ? data.address : "",
    phone: typeof data.phone === "string" ? data.phone : "",
    active: data.active === true,
    createdAt: toIsoDate(data.createdAt),
  };
}

function mapUserDoc(uid: string, data: Record<string, unknown>): UserProfile {
  const rawBranchId =
    typeof data.branchId === "string" && data.branchId.trim().length > 0
      ? data.branchId.trim()
      : null;

  return {
    uid,
    email: typeof data.email === "string" ? data.email : "",
    displayName: typeof data.displayName === "string" ? data.displayName : "",
    role: data.role === "admin" ? "admin" : "branch_manager",
    branchId: rawBranchId,
    active: data.active === true,
    createdAt: toIsoDate(data.createdAt),
  };
}

export async function listBranches(): Promise<Branch[]> {
  const db = getFirestoreDb();
  const snapshot = await getDocs(
    query(collection(db, "branches"), orderBy("name", "asc")),
  );
  return snapshot.docs.map((item) =>
    mapBranchDoc(item.id, item.data() as Record<string, unknown>),
  );
}

export async function getBranchById(branchId: string): Promise<Branch | null> {
  const db = getFirestoreDb();
  const snapshot = await getDoc(doc(db, "branches", branchId));
  if (!snapshot.exists()) {
    return null;
  }
  return mapBranchDoc(
    snapshot.id,
    snapshot.data() as Record<string, unknown>,
  );
}

export async function createBranch(rawInput: BranchInput): Promise<Branch> {
  const parsed = branchInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new Error(
      parsed.error.issues[0]?.message ?? "Datos del Punto de Venta inválidos.",
    );
  }

  const db = getFirestoreDb();
  const existingWithCode = await getDocs(
    query(
      collection(db, "branches"),
      where("code", "==", parsed.data.code),
    ),
  );
  if (!existingWithCode.empty) {
    throw new Error(
      `Ya existe un Punto de Venta con el código ${parsed.data.code}.`,
    );
  }

  const docRef = await addDoc(collection(db, "branches"), {
    name: parsed.data.name,
    code: parsed.data.code,
    address: parsed.data.address,
    phone: parsed.data.phone,
    active: parsed.data.active,
    createdAt: serverTimestamp(),
  });

  return {
    id: docRef.id,
    ...parsed.data,
    createdAt: new Date().toISOString(),
  };
}

export async function updateBranch(
  branchId: string,
  rawInput: BranchInput,
): Promise<void> {
  const parsed = branchInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new Error(
      parsed.error.issues[0]?.message ?? "Datos del Punto de Venta inválidos.",
    );
  }

  const db = getFirestoreDb();
  const existingWithCode = await getDocs(
    query(
      collection(db, "branches"),
      where("code", "==", parsed.data.code),
    ),
  );
  const conflict = existingWithCode.docs.find((item) => item.id !== branchId);
  if (conflict) {
    throw new Error(
      `Ya existe otro Punto de Venta con el código ${parsed.data.code}.`,
    );
  }

  await updateDoc(doc(db, "branches", branchId), {
    name: parsed.data.name,
    code: parsed.data.code,
    address: parsed.data.address,
    phone: parsed.data.phone,
    active: parsed.data.active,
  });
}

export async function toggleBranchActive(
  branchId: string,
  active: boolean,
): Promise<void> {
  const db = getFirestoreDb();
  await updateDoc(doc(db, "branches", branchId), { active });
}

export async function listBranchManagers(): Promise<UserProfile[]> {
  const db = getFirestoreDb();
  const snapshot = await getDocs(
    query(collection(db, "users"), where("role", "==", "branch_manager")),
  );
  return snapshot.docs
    .map((item) => mapUserDoc(item.id, item.data() as Record<string, unknown>))
    .sort((a, b) => a.displayName.localeCompare(b.displayName, "es"));
}

/**
 * Crea un usuario branch_manager usando una instancia secundaria temporal de
 * Firebase Auth en memoria para NO cerrar la sesión activa del Administrador
 * (docs/02_ARCHITECTURE.md §4).
 */
export async function createBranchManagerUser(
  rawInput: CreateBranchManagerInput,
): Promise<UserProfile> {
  const parsed = createBranchManagerSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new Error(
      parsed.error.issues[0]?.message ?? "Datos del encargado inválidos.",
    );
  }

  const db = getFirestoreDb();
  const branch = await getBranchById(parsed.data.branchId);
  if (!branch) {
    throw new Error("El Punto de Venta seleccionado no existe.");
  }

  const env = getClientEnv();
  const secondaryAppName = `user-creator-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  let secondaryApp: FirebaseApp | null = null;
  let secondaryAuth: Auth | null = null;
  let createdAuthUser: User | null = null;

  try {
    secondaryApp = initializeApp(env.firebase, secondaryAppName);
    secondaryAuth = getAuth(secondaryApp);

    if (env.useFirebaseEmulator) {
      connectAuthEmulator(secondaryAuth, "http://127.0.0.1:9099", {
        disableWarnings: true,
      });
    }

    const credential = await createUserWithEmailAndPassword(
      secondaryAuth,
      parsed.data.email,
      parsed.data.password,
    );
    createdAuthUser = credential.user;

    await setDoc(doc(db, "users", credential.user.uid), {
      email: parsed.data.email,
      displayName: parsed.data.displayName,
      role: "branch_manager",
      branchId: parsed.data.branchId,
      active: true,
      createdAt: serverTimestamp(),
    });

    return {
      uid: credential.user.uid,
      email: parsed.data.email,
      displayName: parsed.data.displayName,
      role: "branch_manager",
      branchId: parsed.data.branchId,
      active: true,
      createdAt: new Date().toISOString(),
    };
  } catch (error) {
    // Si Auth creó el usuario pero falló Firestore, evita dejar cuenta huérfana
    if (createdAuthUser) {
      await deleteUser(createdAuthUser).catch(() => {});
    }
    throw new Error(mapAuthErrorToMessage(error));
  } finally {
    if (secondaryAuth) {
      await firebaseSignOut(secondaryAuth).catch(() => {});
    }
    if (secondaryApp) {
      await deleteApp(secondaryApp).catch(() => {});
    }
  }
}

export async function updateBranchManagerAccess(
  uid: string,
  rawInput: UpdateBranchManagerInput,
): Promise<void> {
  const parsed = updateBranchManagerSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new Error(
      parsed.error.issues[0]?.message ?? "Datos del encargado inválidos.",
    );
  }

  const db = getFirestoreDb();
  if (parsed.data.branchId) {
    const branch = await getBranchById(parsed.data.branchId);
    if (!branch) {
      throw new Error("El Punto de Venta seleccionado no existe.");
    }
  }

  await updateDoc(doc(db, "users", uid), {
    displayName: parsed.data.displayName,
    branchId: parsed.data.branchId,
    active: parsed.data.branchId ? parsed.data.active : false,
  });
}

/**
 * Elimina de forma permanente el perfil de un Encargado (`users/{uid}`).
 * Revoca de inmediato cualquier sesión activa y acceso a Firestore sin afectar
 * facturas ni recepciones históricas (que conservan solo el UID informativo).
 */
export async function deleteBranchManagerProfile(uid: string): Promise<void> {
  const trimmed = uid.trim();
  if (trimmed.length === 0) {
    throw new Error("Identificador de encargado inválido.");
  }

  const db = getFirestoreDb();
  const userRef = doc(db, "users", trimmed);
  const snap = await getDoc(userRef);
  if (!snap.exists()) {
    throw new Error("El encargado indicado ya no existe.");
  }

  const data = snap.data() as Record<string, unknown>;
  if (data.role !== "branch_manager") {
    throw new Error("Solo se pueden eliminar perfiles de encargados de Punto de Venta.");
  }

  await deleteDoc(userRef);
}

export interface BranchDeletionBlockerItem {
  itemId: string;
  ref: string;
  name: string;
  quantity: number;
  unitType: UnitType;
}

export interface BranchDeletionEligibility {
  canDelete: boolean;
  inTransitShipmentsCount: number;
  pendingReturnsCount: number;
  positiveStockItems: BranchDeletionBlockerItem[];
  openDraftsCount: number;
  assignedManagers: UserProfile[];
  historicalInvoicesCount: number;
}

/**
 * Inspecciona si un Punto de Venta puede eliminarse de forma segura sin dejar
 * mercancía en el aire ni inventario físico sin devolver a Bodega.
 */
export async function inspectBranchDeletionEligibility(
  branchId: string,
): Promise<BranchDeletionEligibility> {
  const trimmed = branchId.trim();
  if (trimmed.length === 0) {
    throw new Error("Identificador de Punto de Venta inválido.");
  }

  const db = getFirestoreDb();
  const [shipmentsSnap, returnsSnap, stockSnap, invoicesSnap, managersSnap] =
    await Promise.all([
      getDocs(
        query(
          collection(db, "branch_shipments"),
          where("branchId", "==", trimmed),
        ),
      ),
      getDocs(
        query(
          collection(db, "branch_returns"),
          where("branchId", "==", trimmed),
        ),
      ),
      getDocs(collection(db, "branches", trimmed, "stock")),
      getDocs(
        query(collection(db, "invoices"), where("branchId", "==", trimmed)),
      ),
      getDocs(
        query(collection(db, "users"), where("role", "==", "branch_manager")),
      ),
    ]);

  let inTransitShipmentsCount = 0;
  for (const docSnap of shipmentsSnap.docs) {
    const data = docSnap.data() as Record<string, unknown>;
    if (data.status === "ENVIADA") {
      inTransitShipmentsCount++;
    }
  }

  let pendingReturnsCount = 0;
  for (const docSnap of returnsSnap.docs) {
    const data = docSnap.data() as Record<string, unknown>;
    if (data.status === "ENVIADA") {
      pendingReturnsCount++;
    }
  }

  const positiveStockItems: BranchDeletionBlockerItem[] = [];
  for (const docSnap of stockSnap.docs) {
    const data = docSnap.data() as Record<string, unknown>;
    const qty =
      typeof data.quantity === "number" && Number.isFinite(data.quantity)
        ? data.quantity
        : 0;
    if (qty > 0) {
      positiveStockItems.push({
        itemId: docSnap.id,
        ref: typeof data.ref === "string" ? data.ref : docSnap.id,
        name: typeof data.name === "string" ? data.name : docSnap.id,
        quantity: qty,
        unitType: data.unitType === "GRAM" ? "GRAM" : "UNIT",
      });
    }
  }

  let openDraftsCount = 0;
  let historicalInvoicesCount = 0;
  for (const docSnap of invoicesSnap.docs) {
    const data = docSnap.data() as Record<string, unknown>;
    if (data.status === "BORRADOR") {
      openDraftsCount++;
    } else {
      historicalInvoicesCount++;
    }
  }

  const assignedManagers: UserProfile[] = [];
  for (const docSnap of managersSnap.docs) {
    const mapped = mapUserDoc(
      docSnap.id,
      docSnap.data() as Record<string, unknown>,
    );
    if (mapped.branchId === trimmed) {
      assignedManagers.push(mapped);
    }
  }

  const canDelete =
    inTransitShipmentsCount === 0 &&
    pendingReturnsCount === 0 &&
    positiveStockItems.length === 0;

  return {
    canDelete,
    inTransitShipmentsCount,
    pendingReturnsCount,
    positiveStockItems,
    openDraftsCount,
    assignedManagers,
    historicalInvoicesCount,
  };
}

export interface DeleteBranchSafeParams {
  branchId: string;
  alsoDeleteManagers?: boolean;
}

export interface DeleteBranchSafeResult {
  unassignedManagersCount: number;
  deletedManagersCount: number;
  unlinkedDraftsCount: number;
}

/**
 * Elimina de forma segura un Punto de Venta (`branches/{branchId}`):
 * - Bloquea si hay envíos/devoluciones en tránsito o stock físico > 0.
 * - Desvincula borradores abiertos (`branchId: ""`).
 * - Desactiva y deja "Sin asignar" (`branchId: null, active: false`) a sus encargados,
 *   o elimina sus perfiles si `alsoDeleteManagers === true`.
 * - Limpia documentos en cero de `branches/{id}/stock` y elimina `branches/{id}`
 *   sin alterar facturas ni reportes históricos (que preservan `branchName`).
 */
export async function deleteBranchSafe({
  branchId,
  alsoDeleteManagers = false,
}: DeleteBranchSafeParams): Promise<DeleteBranchSafeResult> {
  const trimmed = branchId.trim();
  const branch = await getBranchById(trimmed);
  if (!branch) {
    throw new Error("El Punto de Venta indicado ya no existe.");
  }

  const eligibility = await inspectBranchDeletionEligibility(trimmed);
  if (!eligibility.canDelete) {
    if (eligibility.inTransitShipmentsCount > 0) {
      throw new Error(
        `No se puede eliminar "${branch.name}" porque tiene ${eligibility.inTransitShipmentsCount} envío(s) en tránsito pendiente(s) de recibir o anular.`,
      );
    }
    if (eligibility.pendingReturnsCount > 0) {
      throw new Error(
        `No se puede eliminar "${branch.name}" porque tiene ${eligibility.pendingReturnsCount} devolución(es) pendiente(s) de confirmar en Bodega.`,
      );
    }
    throw new Error(
      `No se puede eliminar "${branch.name}" mientras tenga stock físico (${eligibility.positiveStockItems.length} referencia(s) con saldo > 0). Registra primero una devolución a Bodega o un ajuste de conteo a 0.`,
    );
  }

  const db = getFirestoreDb();
  const [stockSnap, invoicesSnap] = await Promise.all([
    getDocs(collection(db, "branches", trimmed, "stock")),
    getDocs(
      query(collection(db, "invoices"), where("branchId", "==", trimmed)),
    ),
  ]);

  type BatchOp =
    | { kind: "delete"; ref: DocumentReference }
    | { kind: "update"; ref: DocumentReference; data: Record<string, unknown> };

  const ops: BatchOp[] = [];
  let unlinkedDraftsCount = 0;
  let unassignedManagersCount = 0;
  let deletedManagersCount = 0;

  for (const invDoc of invoicesSnap.docs) {
    const data = invDoc.data() as Record<string, unknown>;
    if (data.status === "BORRADOR") {
      ops.push({
        kind: "update",
        ref: invDoc.ref,
        data: {
          branchId: "",
          branchName: "",
          updatedAt: serverTimestamp(),
        },
      });
      unlinkedDraftsCount++;
    }
  }

  for (const manager of eligibility.assignedManagers) {
    const userRef = doc(db, "users", manager.uid);
    if (alsoDeleteManagers) {
      ops.push({ kind: "delete", ref: userRef });
      deletedManagersCount++;
    } else {
      ops.push({
        kind: "update",
        ref: userRef,
        data: {
          branchId: null,
          active: false,
        },
      });
      unassignedManagersCount++;
    }
  }

  for (const stockDoc of stockSnap.docs) {
    ops.push({ kind: "delete", ref: stockDoc.ref });
  }

  ops.push({ kind: "delete", ref: doc(db, "branches", trimmed) });

  const MAX_BATCH_OPS = 450;
  for (let start = 0; start < ops.length; start += MAX_BATCH_OPS) {
    const chunk = ops.slice(start, start + MAX_BATCH_OPS);
    const batch = writeBatch(db);
    for (const op of chunk) {
      if (op.kind === "delete") {
        batch.delete(op.ref);
      } else {
        batch.update(op.ref, op.data);
      }
    }
    await batch.commit();
  }

  return {
    unassignedManagersCount,
    deletedManagersCount,
    unlinkedDraftsCount,
  };
}
