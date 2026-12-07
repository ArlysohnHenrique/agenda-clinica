import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { ScheduleModule } from '@nestjs/schedule';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AppointmentsModule } from './appointments/appointments.module';
import { AuditModule } from './audit/audit.module';
import { AuthModule } from './auth/auth.module';
import { AvailabilityModule } from './availability/availability.module';
import { BookingModule } from './booking/booking.module';
import { CalendarModule } from './calendar/calendar.module';
import { ClinicModule } from './clinic/clinic.module';
import { AuthGuard } from './common/guards/auth.guard';
import { CsrfGuard } from './common/guards/csrf.guard';
import { RolesGuard } from './common/guards/roles.guard';
import { validateEnv } from './config/env';
import { FinanceModule } from './finance/finance.module';
import { GoogleModule } from './google/google.module';
import { HealthController } from './health.controller';
import { DemoModule } from './demo/demo.module';
import { EmailModule } from './email/email.module';
import { MaintenanceModule } from './maintenance/maintenance.module';
import { PatientsModule } from './patients/patients.module';
import { PaymentsModule } from './payments/payments.module';
import { PatientBillingModule } from './patient-billing/patient-billing.module';
import { FormsModule } from './forms/forms.module';
import { PortalModule } from './portal/portal.module';
import { BookingLinkModule } from './booking-link/booking-link.module';
import { ScheduleBlocksModule } from './schedule-blocks/schedule-blocks.module';
import { DashboardModule } from './dashboard/dashboard.module';
import { WaitlistModule } from './waitlist/waitlist.module';
import { PrismaModule } from './prisma/prisma.module';
import { RecordsModule } from './records/records.module';
import { RemindersModule } from './reminders/reminders.module';
import { SettingsModule } from './settings/settings.module';
import { PlatformModule } from './platform/platform.module';
import { BillingModule } from './billing/billing.module';
import { UsersModule } from './users/users.module';
import { SuggestionsModule } from './suggestions/suggestions.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnv }),
    // Limite geral por IP: 100 requisições por minuto (rotas sensíveis têm limites menores).
    ThrottlerModule.forRoot([{ name: 'default', ttl: 60_000, limit: 100 }]),
    JwtModule.register({ global: true }),
    ScheduleModule.forRoot(),
    PrismaModule,
    SettingsModule,
    AuditModule,
    AuthModule,
    UsersModule,
    SuggestionsModule,
    PatientsModule,
    AppointmentsModule,
    RecordsModule,
    FinanceModule,
    ClinicModule,
    AvailabilityModule,
    BookingModule,
    CalendarModule,
    GoogleModule,
    RemindersModule,
    MaintenanceModule,
    DemoModule,
    EmailModule,
    PaymentsModule,
    PatientBillingModule,
    FormsModule,
    ScheduleBlocksModule,
    DashboardModule,
    BookingLinkModule,
    WaitlistModule,
    PortalModule,
    PlatformModule,
    BillingModule,
  ],
  controllers: [HealthController],
  providers: [
    // A ordem importa: limite de taxa → CSRF → autenticação → papel.
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: CsrfGuard },
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
  ],
})
export class AppModule {}
