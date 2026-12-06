import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "./errors";
import type { Row, Update } from "./db";
import { textSchema, normalizeText, idSchema } from "./validation";
import { z } from "zod";

export type UserWord = Row<"user_words">;

export async function listMyWords(): Promise<UserWord[]> {
  return unwrap(await supabase.from("user_words").select("*").order("created_at", { ascending: false }), "load your words");
}

export async function addMyWord(userId: string, word: string, dictionaryWordId?: string): Promise<UserWord> {
 const parsed=textSchema.parse(word);
 const result=await supabase.from("user_words").upsert({user_id:userId,word:parsed,dictionary_word_id:dictionaryWordId??null,source:dictionaryWordId?"dictionary":"manual"},{onConflict:"user_id,normalized_word",ignoreDuplicates:true});
 if(result.error)throw result.error;
 return unwrap(await supabase.from("user_words").select("*").eq("user_id",userId).eq("normalized_word",parsed.toLowerCase()).single(),"load saved word");
}

export async function updateMyWord(id: string, patch: Update<"user_words">): Promise<UserWord> {
  return unwrap(await supabase.from("user_words").update({ learning_status: z.enum(["new","learning","known","needs_practice","skipped"]).parse(patch.learning_status) }).eq("id", id).select().single(), "update the word");
}

export async function deleteMyWord(id:string){const {error}=await supabase.from("user_words").delete().eq("id",idSchema.parse(id));if(error)throw error;}
