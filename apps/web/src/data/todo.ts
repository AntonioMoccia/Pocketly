/**
 * La lista "Da fare" letta dall'API.
 */
import { api } from "@/lib/api";
import type { TodoItem } from "@pocketly/domain/todo";

export type { TodoItem };

export function listTodo(): Promise<TodoItem[]> {
  return api.get<TodoItem[]>("/todo");
}
