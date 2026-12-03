/**
 * Cria uma clínica de demonstração para desenvolvimento local.
 * Uso: SEED_ADMIN_PASSWORD="umaSenhaForte123" npm run prisma:seed
 * Não rode em produção.
 */
import { PrismaClient, Role } from '@prisma/client';
import * as argon2 from 'argon2';

const prisma = new PrismaClient();

async function main(): Promise<void> {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('O seed de demonstração não deve rodar em produção');
  }
  const password = process.env.SEED_ADMIN_PASSWORD;
  if (!password || !/^(?=.*[A-Za-z])(?=.*\d).{10,128}$/.test(password)) {
    throw new Error('Defina SEED_ADMIN_PASSWORD com 10+ caracteres, letras e números');
  }

  const email = 'admin@demo.local';
  if (await prisma.user.findUnique({ where: { email } })) {
    console.log('Dados de demonstração já existem.');
    return;
  }

  const passwordHash = await argon2.hash(password, { type: argon2.argon2id });
  const clinic = await prisma.clinic.create({
    data: { name: 'Clínica Demonstração', slug: 'demo', onlineBookingEnabled: true },
  });

  const admin = await prisma.user.create({
    data: { clinicId: clinic.id, name: 'Administrador', email, passwordHash, role: Role.ADMIN, color: '#0d9488', specialty: 'Psicologia' },
  });

  // Atende de segunda a sexta, 8h–12h e 14h–18h, sessões de 50 minutos.
  await prisma.availability.createMany({
    data: [1, 2, 3, 4, 5].flatMap((weekday) => [
      { userId: admin.id, weekday, startMinute: 8 * 60, endMinute: 12 * 60, slotMinutes: 50 },
      { userId: admin.id, weekday, startMinute: 14 * 60, endMinute: 18 * 60, slotMinutes: 50 },
    ]),
  });
  await prisma.patient.createMany({
    data: [
      { clinicId: clinic.id, name: 'Ana Souza', phone: '11999990001', consentAt: new Date() },
      { clinicId: clinic.id, name: 'Bruno Lima', phone: '11999990002', consentAt: new Date() },
      { clinicId: clinic.id, name: 'Carla Mendes', email: 'carla@example.com', consentAt: new Date() },
    ],
  });

  console.log(`Clínica de demonstração criada. Login: ${email}. Página pública: /agendar/demo`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
