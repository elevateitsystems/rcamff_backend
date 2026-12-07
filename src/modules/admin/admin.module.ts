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
import { AdminFacultyService } from './admin-faculty.service';
import {
  AdminDashboardController,
  AdminFacultyController,
  AdminKbImportController,
  AdminMembersController,
  AdminPaymentsController,
  AdminPricingController,
  AdminUploadsController,
} from './admin.controller';
import { KbImportService } from './kb-import.service';
import { UploadsService } from './uploads.service';

/** Everything under /api/admin (admin role only). Files are stored in MinIO. */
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
    AdminFacultyController,
    AdminPaymentsController,
  ],
  providers: [
    AdminContentService,
    AdminMembersService,
    AdminFacultyService,
    AdminCommerceService,
    KbImportService,
    UploadsService,
  ],
})
export class AdminModule {}
