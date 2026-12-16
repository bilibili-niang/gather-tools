using UnityEngine;

namespace Rogue.Gameplay
{
    /// <summary>
    /// 阶段1 唯一的数值中心。所有玩法数值都从这里读，代码里禁止裸数值。
    /// 阶段2 敌人/房间增多后再拆 EnemyData / RoomData，当前保持单文件。
    /// </summary>
    [CreateAssetMenu(menuName = "Rogue/GameBalance", fileName = "Balance_Main")]
    public class GameBalance : ScriptableObject
    {
        [Header("玩家")]
        public float playerMoveSpeed = 5f;
        public float playerMaxHP = 100f;
        public float dodgeDistance = 3f;
        public float dodgeCooldown = 1.5f;
        public float dodgeInvincibleTime = 0.2f;

        [Header("输入")]
        public float moveDeadzone = 0.15f;
        public float aimDeadzone = 0.15f;
        public float gamepadAimDistance = 3f;

        [Header("资源·灵晶")]
        public int crystalStart = 3;
        public int crystalMax = 10;
        public int crystalPerKill = 1;
        public float pickupRadius = 1.5f;
        // 以下两项为拾取手感补充值，原文档未列
        public float pickupCollectDistance = 0.3f;
        public float pickupMagnetSpeed = 8f;

        [Header("箭塔图腾")]
        public int totemCost = 2;
        public float totemMaxHP = 50f;
        public float totemRange = 6f;
        public float totemFireInterval = 1f;
        public float totemBaseDamage = 8f;
        public int totemMaxCount = 3;
        public float projectileSpeed = 12f;
        public float projectileLifetime = 3f;
        public float minTotemSpacing = 2f;

        [Header("敌人·Rusher")]
        public float rusherHP = 30f;
        public float rusherSpeed = 4f;
        public float rusherDamage = 10f;
        // 接触判定距离为补充值：玩家与敌人各自约 0.5m 半径
        public float rusherContactRange = 1f;
        // 出场升起时间，文档定为 0.5s
        public float enemySpawnRiseTime = 0.5f;

        [Header("房间")]
        public int[] waveEnemyCounts = { 3, 5, 8 };
        public float arenaHalfSize = 15f;
        public float spawnInterval = 0.4f;

        [Header("受伤规则")]
        public float sameSourceInvulnTime = 0.8f;
        public float hitstopDuration = 0.05f;

        [Header("死亡表现")]
        public float deathSlowMotionScale = 0.3f;
        public float deathSlowMotionDuration = 0.5f;
    }
}
