/**
 * La lista "Da fare" della home.
 */
import { Controller, Get } from "@nestjs/common";
import { todoList } from "@api/data/todo";
import { Ctx } from "../common/guards";
import type { RequestContext } from "../common/context";

@Controller("todo")
export class TodoController {
  @Get()
  list(@Ctx() ctx: RequestContext) {
    return todoList(ctx.household.id);
  }
}
