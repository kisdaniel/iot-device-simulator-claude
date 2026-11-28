import type { SwitchGroup } from '@iot-sim/shared';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Put,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { SwitchGroupRequestDto } from './switch-groups.dto.js';
import { SwitchGroupsService } from './switch-groups.service.js';

@ApiTags('switch-groups')
@Controller('switch-groups')
export class SwitchGroupsController {
  constructor(private readonly groups: SwitchGroupsService) {}

  @Get()
  @ApiOperation({ summary: 'Kapcsolócsoportok listája a tagokkal' })
  list(): Promise<SwitchGroup[]> {
    return this.groups.list();
  }

  @Get(':id')
  @ApiOperation({ summary: 'Egy csoport' })
  get(@Param('id') id: string): Promise<SwitchGroup> {
    return this.groups.get(id);
  }

  @Post()
  @ApiOperation({
    summary:
      'Új csoport; üres MQTT-név esetén a megnevezésből képződik; foglalt MQTT-névre 409',
  })
  create(@Body() body: SwitchGroupRequestDto): Promise<SwitchGroup> {
    return this.groups.create(body);
  }

  @Put(':id')
  @ApiOperation({
    summary:
      'Csoport módosítása (megnevezés, MQTT-név és a tagok teljes listája)',
  })
  update(
    @Param('id') id: string,
    @Body() body: SwitchGroupRequestDto,
  ): Promise<SwitchGroup> {
    return this.groups.update(id, body);
  }

  @Delete(':id')
  @HttpCode(204)
  @ApiOperation({ summary: 'Csoport törlése; a kapcsolókat nem érinti' })
  remove(@Param('id') id: string): Promise<void> {
    return this.groups.remove(id);
  }
}
