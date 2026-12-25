import {
  ENERGY_MONITOR_CONFIG_FILE,
  type EnergyMonitorConfigResult,
} from '@iot-sim/shared';
import { Body, Controller, Header, HttpCode, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { SimulationService } from '../simulation/simulation.service.js';
import { EnergyMonitorOptionsDto } from './energy-monitor.dto.js';
import { buildEnergyMonitorConfig } from './energy-config.js';

@ApiTags('energy-monitor')
@Controller('energy-monitor')
export class EnergyMonitorController {
  constructor(private readonly simulation: SimulationService) {}

  @Post('config')
  @HttpCode(200)
  @ApiOperation({
    summary:
      'Energiamonitor-konfiguráció (energy.yaml) a szimulált eszközökből, a mérők listájával',
  })
  config(@Body() options: EnergyMonitorOptionsDto): EnergyMonitorConfigResult {
    return this.build(options);
  }

  @Post('energy.yaml')
  @HttpCode(200)
  @Header('Content-Type', 'text/yaml; charset=utf-8')
  @Header(
    'Content-Disposition',
    `attachment; filename="${ENERGY_MONITOR_CONFIG_FILE}"`,
  )
  @ApiOperation({ summary: 'Ugyanez letölthető YAML-fájlként' })
  file(@Body() options: EnergyMonitorOptionsDto): string {
    return this.build(options).yaml;
  }

  private build(options: EnergyMonitorOptionsDto): EnergyMonitorConfigResult {
    const devices = this.simulation
      .list()
      .map(({ status: _status, ...device }) => device);
    return buildEnergyMonitorConfig(
      devices,
      options,
      process.env.TZ || Intl.DateTimeFormat().resolvedOptions().timeZone,
    );
  }
}
