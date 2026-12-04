import { Transform } from 'class-transformer';
import { IsBoolean, IsIn, IsNumber, IsOptional, IsString, Matches, Max, Min } from 'class-validator';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export class UpdatePaymentSettingsDto {
  /** Access Token do Mercado Pago (produção "APP_USR-..." ou teste "TEST-..."). Só é gravado, nunca devolvido. */
  @IsOptional()
  @Transform(trim)
  @IsString()
  @Matches(/^(APP_USR|TEST)-[A-Za-z0-9-]{20,200}$/, { message: 'Access Token inválido: copie o valor que começa com APP_USR- ou TEST-' })
  accessToken?: string;

  /** Chave secreta dos avisos (Webhooks), para conferir a assinatura. */
  @IsOptional()
  @Transform(trim)
  @IsString()
  @Matches(/^[A-Za-z0-9]{16,128}$/, { message: 'Chave secreta inválida' })
  webhookSecret?: string;

  @IsOptional()
  @IsBoolean()
  passFees?: boolean;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(20)
  pixFeePercent?: number;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(20)
  cardFeePercent?: number;
}

export class CheckoutDto {
  @IsIn(['PIX', 'CARD'])
  method!: 'PIX' | 'CARD';
}

/** Gerar o link de cobrança e, se der, enviar ao paciente pelo WhatsApp do sistema. */
export class PaymentLinkDto {
  @IsOptional()
  @IsBoolean()
  sendWhatsApp?: boolean;
}
