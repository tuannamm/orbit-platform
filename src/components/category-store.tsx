"use client";
import { createContext, useContext } from "react";
import type { Category } from "@/lib/categories";
const Categories = createContext<Category[]>([]);
export const CategoryProvider = Categories.Provider;
export function useCategories() { return useContext(Categories); }
