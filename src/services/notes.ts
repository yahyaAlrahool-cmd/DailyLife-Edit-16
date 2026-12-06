import { supabase } from "@/integrations/supabase/client";
import { z } from "zod";
import { ServiceError, unwrap } from "./errors";
import type { Insert, Row } from "./db";
import { textSchema, idSchema } from "./validation";

export type Note = Row<"notes">;

export async function listNotes(type?: "general" | "word"): Promise<Note[]> {
  let q = supabase.from("notes").select("*").order("created_at", { ascending: false });
  if (type) q = q.eq("note_type", type);
  return unwrap(await q, "load notes");
}
export async function createNote(note: Insert<"notes">): Promise<Note> {
  return unwrap(await supabase.from("notes").insert({ ...note, content: textSchema.parse(note.content) }).select().single(), "save the note");
}
export async function updateNote(id: string, content: string): Promise<Note> {
  return unwrap(await supabase.from("notes").update({ content: textSchema.parse(content), updated_at: new Date().toISOString() }).eq("id", idSchema.parse(id)).select().single(), "update the note");
}
export async function deleteNote(id: string): Promise<void> {
  const { error } = await supabase.from("notes").delete().eq("id", idSchema.parse(id));
  if (error) throw new Error(`Could not delete the note: ${error.message}`);
}

export async function listStepNotes(stepId: string) { return unwrap(await supabase.from("notes").select("*").eq("session_step_id", idSchema.parse(stepId)).order("created_at"), "load step notes"); }

/**
 * Autosaves the single general note of one activity step. Empty content removes the note.
 * Returns the saved note, or null when the note was cleared.
 */
export async function saveGeneralNote(stepId: string, content: string): Promise<Note | null> {
  const { data, error } = await supabase.rpc("save_general_note", { _step_id: idSchema.parse(stepId), _content: z.string().max(20000).parse(content) });
  if (error) throw new ServiceError(`Could not save the note: ${error.message}`, error);
  const row = data as Note | null;
  return row && row.id ? row : null;
}
