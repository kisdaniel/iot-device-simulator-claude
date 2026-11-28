import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Kapcsolócsoportok és tagjaik. */
export class SwitchGroups1795900000000 implements MigrationInterface {
  name = 'SwitchGroups1795900000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "switch_groups" (
        "id" text PRIMARY KEY NOT NULL,
        "name" text NOT NULL,
        "mqtt_name" text NOT NULL,
        "created_at" text NOT NULL,
        "updated_at" text NOT NULL,
        CONSTRAINT "UQ_switch_groups_mqtt_name" UNIQUE ("mqtt_name")
      )
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX "IDX_switch_groups_mqtt_name_nocase"
        ON "switch_groups" ("mqtt_name" COLLATE NOCASE)
    `);
    await queryRunner.query(`
      CREATE TABLE "switch_group_members" (
        "group_id" text NOT NULL,
        "device_id" text NOT NULL,
        "idx" integer NOT NULL,
        "position" integer NOT NULL,
        PRIMARY KEY ("group_id", "device_id", "idx"),
        CONSTRAINT "FK_switch_group_members_group" FOREIGN KEY ("group_id")
          REFERENCES "switch_groups" ("id") ON DELETE CASCADE,
        CONSTRAINT "FK_switch_group_members_device" FOREIGN KEY ("device_id")
          REFERENCES "devices" ("id") ON DELETE CASCADE
      )
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "switch_group_members"`);
    await queryRunner.query(`DROP INDEX "IDX_switch_groups_mqtt_name_nocase"`);
    await queryRunner.query(`DROP TABLE "switch_groups"`);
  }
}
