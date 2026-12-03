import { Global, Module } from '@nestjs/common';
import { DemoService } from './demo.service';

/** Global: autenticação, usuários e Google consultam se a conta é de demonstração. */
@Global()
@Module({ providers: [DemoService], exports: [DemoService] })
export class DemoModule {}
