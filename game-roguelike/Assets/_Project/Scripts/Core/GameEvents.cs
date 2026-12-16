using System;
using UnityEngine;

namespace Rogue.Gameplay
{
    /// <summary>
    /// 静态事件总线：战斗逻辑只 Raise 事件，UI / 统计 / 音效自行订阅，互不直接引用。
    /// 订阅方必须在 OnEnable 订阅、OnDisable 退订，场景重载时才能干净解绑。
    /// </summary>
    public static class GameEvents
    {
        public static event Action RunStarted;
        public static event Action<int> CrystalChanged;
        public static event Action<TotemBase> TotemPlaced;
        public static event Action<TotemBase> TotemDestroyed;
        public static event Action<float> PlayerDamaged;
        public static event Action PlayerDead;
        public static event Action<int, int> WaveStarted;
        public static event Action RoomCleared;
        public static event Action<EnemyHealth> EnemyKilled;
        public static event Action<float, Vector3> EnemyHit;

        public static void RaiseRunStarted() => RunStarted?.Invoke();
        public static void RaiseCrystalChanged(int amount) => CrystalChanged?.Invoke(amount);
        public static void RaiseTotemPlaced(TotemBase totem) => TotemPlaced?.Invoke(totem);
        public static void RaiseTotemDestroyed(TotemBase totem) => TotemDestroyed?.Invoke(totem);
        public static void RaisePlayerDamaged(float remainingHP) => PlayerDamaged?.Invoke(remainingHP);
        public static void RaisePlayerDead() => PlayerDead?.Invoke();
        public static void RaiseWaveStarted(int waveIndex, int waveTotal) => WaveStarted?.Invoke(waveIndex, waveTotal);
        public static void RaiseRoomCleared() => RoomCleared?.Invoke();
        public static void RaiseEnemyKilled(EnemyHealth enemy) => EnemyKilled?.Invoke(enemy);
        public static void RaiseEnemyHit(float damage, Vector3 position) => EnemyHit?.Invoke(damage, position);
    }
}
