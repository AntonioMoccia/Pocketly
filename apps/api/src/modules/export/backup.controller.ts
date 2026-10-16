/**
 * Ripristino di un backup JSON prodotto dall'export. Sostituisce tutti i
 * dati dell'household: per questo e riservato all'owner.
 */
import { Body, Controller, Post } from "@nestjs/common";
import { restoreBackup } from "@api/data/backup";
import { Ctx, OwnerOnly } from "../../common/guards";
import type { RequestContext } from "../../common/context";

@Controller("backup")
export class BackupController {
  @OwnerOnly()
  @Post("restore")
  async restore(@Ctx() ctx: RequestContext, @Body() body: unknown) {
    return { restored: await restoreBackup(ctx.household.id, body) };
  }
}
