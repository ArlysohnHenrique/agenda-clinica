import { Module } from '@nestjs/common';
import { BackupService } from './backup.service';
import { CloudBackupService } from './cloud-backup.service';

/** Backups do banco: arquivo cifrado, backups do Railway e o envio diário ao Google Drive. */
@Module({
  providers: [BackupService, CloudBackupService],
  exports: [BackupService, CloudBackupService],
})
export class BackupModule {}
