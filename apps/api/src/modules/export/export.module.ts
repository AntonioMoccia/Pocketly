import { Module } from "@nestjs/common";
import { BackupController } from "./backup.controller";
import { ExportController } from "./export.controller";

@Module({ controllers: [ExportController, BackupController] })
export class ExportModule {}
