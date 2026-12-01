import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { MediaController } from "./media.controller";
import { MediaService } from "./media.service";
import { LocalStorageAdapter } from "./storage.adapter";

@Module({
  imports: [AuthModule],
  controllers: [MediaController],
  providers: [LocalStorageAdapter, MediaService],
  exports: [MediaService, LocalStorageAdapter],
})
export class MediaModule {}
