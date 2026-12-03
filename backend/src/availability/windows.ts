import { BadRequestException } from '@nestjs/common';

export interface TimeWindow {
  weekday: number;
  startMinute: number;
  endMinute: number;
  slotMinutes: number;
}

/** Cada faixa precisa caber no dia, ter ao menos um horário e não se sobrepor a outra no mesmo dia. */
export function validateWindows(items: TimeWindow[]): void {
  for (const item of items) {
    if (item.endMinute - item.startMinute < item.slotMinutes) {
      throw new BadRequestException('Cada faixa precisa comportar pelo menos um atendimento');
    }
  }
  for (let weekday = 0; weekday < 7; weekday++) {
    const day = items.filter((i) => i.weekday === weekday).sort((a, b) => a.startMinute - b.startMinute);
    for (let i = 1; i < day.length; i++) {
      if (day[i].startMinute < day[i - 1].endMinute) {
        throw new BadRequestException('Há faixas de horário sobrepostas no mesmo dia');
      }
    }
  }
}
