"use server";

// M7 display node Server Actions (UC-04). Each one checks the ADMIN role first (FR-1.2).
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/dal";
import {
  createNode, regenerateNodeKey, removeNode, updateNode, type NodeErrors, type NodeInput,
} from "@/lib/nodes";

function back(path: string, params: Record<string, string>): never {
  redirect(`${path}?${new URLSearchParams(params).toString()}`);
}

export type NodeFormState = { errors?: NodeErrors; values?: NodeInput; apiKey?: string; savedNodeId?: string };

function readNodeForm(f: FormData): NodeInput {
  const s = (k: string) => String(f.get(k) ?? "");
  return {
    nodeId: s("nodeId"), name: s("name"), venueId: s("venueId"),
    zoneX: s("zoneX"), zoneY: s("zoneY"), zoneW: s("zoneW"), zoneH: s("zoneH"),
    closeness: s("closeness"), maxFamilySize: s("maxFamilySize"),
  };
}

export async function saveNodeAction(_prev: NodeFormState, formData: FormData): Promise<NodeFormState> {
  const admin = await requireRole("ADMIN");
  const input = readNodeForm(formData);
  const editing = String(formData.get("editing") ?? "");
  if (editing) {
    const r = await updateNode(admin.userId, editing, input);
    if (!r.ok) return { errors: r.errors, values: input };
    back("/admin/nodes", { done: `Node ${editing} saved.` });
  }
  const r = await createNode(admin.userId, input);
  if (!r.ok) return { errors: r.errors, values: input };
  // UC-04 step 4: the key is shown once, here; only its hash is stored
  return { apiKey: r.value.apiKey, savedNodeId: r.value.nodeId };
}

export async function regenerateKeyAction(_prev: NodeFormState, formData: FormData): Promise<NodeFormState> {
  const admin = await requireRole("ADMIN");
  const nodeId = String(formData.get("nodeId") ?? "");
  const r = await regenerateNodeKey(admin.userId, nodeId);
  if (!r.ok) return { errors: r.errors };
  return { apiKey: r.value, savedNodeId: nodeId };
}

export async function removeNodeAction(nodeId: string) {
  const admin = await requireRole("ADMIN");
  const r = await removeNode(admin.userId, nodeId);
  back("/admin/nodes", r.ok ? { done: `Node ${nodeId} removed.` } : { error: r.errors.form ?? "Could not remove." });
}
