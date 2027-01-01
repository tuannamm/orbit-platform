"use server";

import { revalidatePath } from "next/cache";
import type { EntryInput, Exam, WordFields } from "@/lib/lingo";
import { createLingoActions } from "@/lib/lingo-data";
import { getUser } from "@/lib/session";

const actions = createLingoActions({ getUser, revalidate: () => { revalidatePath("/lingo"); revalidatePath("/"); } });

export async function saveWord(input: WordFields & { id?: string }) {
  return actions.saveWord(input);
}

export async function saveWords(exam: Exam, text: string) {
  return actions.saveWords(exam, text);
}

export async function deleteWord(id: string) {
  return actions.deleteWord(id);
}

export async function rateWord(id: string, seen: { box: number; dueOn: string }, remembered: boolean) {
  return actions.rateWord(id, seen, remembered);
}

export async function loadEntry(id: string) {
  return actions.loadEntry(id);
}

export async function saveEntry(input: EntryInput) {
  return actions.saveEntry(input);
}

export async function deleteEntry(id: string) {
  return actions.deleteEntry(id);
}
