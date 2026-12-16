import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createSettingService } from "../src/setting/settingService.js";

/** 每个 test 用独立 HOME 隔离；settingService 的路径按当前 env 每次解析，改 HOME 即隔离。 */
async function withIsolatedHome<T>(run: (homeDir: string) => Promise<T>): Promise<T> {
  const homeDir = await mkdtemp(join(tmpdir(), "zcode-settings-test-"));
  const previousHome = process.env.HOME;
  process.env.HOME = homeDir;
  try {
    return await run(homeDir);
  } finally {
    if (previousHome === undefined) {
      delete process.env.HOME;
    } else {
      process.env.HOME = previousHome;
    }
    await rm(homeDir, { recursive: true, force: true });
  }
}

const settingsFileFor = (homeDir: string) => join(homeDir, ".zcode", "v2", "setting.json");

test("并发双实例写不同字段互不覆盖（main/host 双进程 RMW 丢更新回归）", async () => {
  await withIsolatedHome(async (homeDir) => {
    // main 与 host 各持一个 service 实例；Promise.all 让两条写同时发起，
    // 两次锁外读取都发生在任何落盘之前——旧实现的后写者用锁外旧快照整块
    // 覆盖文件，必然丢掉先写者的字段。多轮循环提高交错命中的稳定性。
    for (let round = 0; round < 15; round += 1) {
      const mainService = createSettingService();
      const hostService = createSettingService();
      await Promise.all([
        mainService.update({ dataBaseDir: `D:/zcode-dev-data-${round}` }),
        hostService.update({ receivePreviewUpdates: true }),
      ]);
      const persisted = JSON.parse(await readFile(settingsFileFor(homeDir), "utf-8"));
      assert.equal(
        persisted.dataBaseDir,
        `D:/zcode-dev-data-${round}`,
        `round ${round}: dataBaseDir 被并发写覆盖`,
      );
      assert.equal(
        persisted.receivePreviewUpdates,
        true,
        `round ${round}: receivePreviewUpdates 被并发写覆盖`,
      );
    }
  });
});

test("顺序写不同字段互不覆盖", async () => {
  await withIsolatedHome(async (homeDir) => {
    const service = createSettingService();
    await service.update({ dataBaseDir: "D:/zcode-dev-data" });
    await service.update({ terminalFontFamily: "JetBrains Mono" });
    const persisted = JSON.parse(await readFile(settingsFileFor(homeDir), "utf-8"));
    assert.equal(persisted.dataBaseDir, "D:/zcode-dev-data");
    assert.equal(persisted.terminalFontFamily, "JetBrains Mono");
  });
});

test("update 只让 patch 字段生效，锁外补写的外部字段保持不变", async () => {
  await withIsolatedHome(async (homeDir) => {
    const service = createSettingService();
    await service.update({ dataBaseDir: "D:/zcode-dev-data" });
    // 模拟另一进程在本次 update 启动前刚落盘的字段；合并基准若仍用
    // 锁外旧快照，这里的外部字段会被抹掉。
    const settingsFile = settingsFileFor(homeDir);
    const current = JSON.parse(await readFile(settingsFile, "utf-8"));
    await writeFile(
      settingsFile,
      JSON.stringify({ ...current, terminalInheritSystemProfile: false }),
      "utf-8",
    );
    await service.update({ receivePreviewUpdates: true });
    const persisted = JSON.parse(await readFile(settingsFile, "utf-8"));
    assert.equal(persisted.dataBaseDir, "D:/zcode-dev-data");
    assert.equal(persisted.receivePreviewUpdates, true);
    assert.equal(persisted.terminalInheritSystemProfile, false);
  });
});
