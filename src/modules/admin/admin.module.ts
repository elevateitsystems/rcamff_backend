import { Module } from '@nestjs/common';
import {
  AdminArticlesController,
  AdminCasesController,
  AdminGlossaryController,
  AdminTestimonialsController,
  AdminToolkitController,
} from './admin-content.controller';
import { AdminContentService } from './admin-content.service';
import { AdminCommerceService } from './admin-commerce.service';
import { AdminMembersService } from './admin-members.service';
import {
  AdminDashboardController,
  AdminKbImportController,
  AdminMembersController,
  AdminPaymentsController,
  AdminPricingController,
  AdminUploadsController,
} from './admin.controller';
import { FilesController } from './files.controller';
import { KbImportService } from './kb-import.service';
import { UploadsService } from './uploads.service';

/** Everything under /api/admin (admin role only) plus public file serving at /api/files. */
@Module({
  controllers: [
    AdminDashboardController,
    AdminCasesController,
    AdminArticlesController,
    AdminKbImportController,
    AdminGlossaryController,
    AdminToolkitController,
    AdminTestimonialsController,
    AdminUploadsController,
    AdminPricingController,
    AdminMembersController,
    AdminPaymentsController,
    FilesController,
  ],
  providers: [
    AdminContentService,
    AdminMembersService,
    AdminCommerceService,
    KbImportService,
    UploadsService,
  ],
})
export class AdminModule {}
