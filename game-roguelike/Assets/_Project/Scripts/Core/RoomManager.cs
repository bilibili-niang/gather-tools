using System.Collections;
using UnityEngine;

namespace Rogue.Gameplay
{
    /// <summary>
    /// 房间波次编排：按 GameBalance.waveEnemyCounts 逐波刷怪，全部清完广播 RoomCleared。
    /// 只做编排，具体生成交给 EnemySpawner。
    /// </summary>
    [DisallowMultipleComponent]
    public class RoomManager : MonoBehaviour
    {
        [SerializeField] private EnemySpawner spawner;

        private int _waveRemaining;
        private bool _running;

        private void OnEnable()
        {
            GameEvents.EnemyKilled += HandleEnemyKilled;
            GameEvents.PlayerDead += HandlePlayerDead;
        }

        private void OnDisable()
        {
            GameEvents.EnemyKilled -= HandleEnemyKilled;
            GameEvents.PlayerDead -= HandlePlayerDead;
        }

        private IEnumerator Start()
        {
            if (spawner == null)
            {
                GameLog.Error("RoomManager", "未指定 EnemySpawner，波次无法开始");
                yield break;
            }

            _running = true;
            GameBalance balance = GameManager.Balance;
            int waveTotal = balance.waveEnemyCounts.Length;

            for (int waveIndex = 0; waveIndex < waveTotal; waveIndex++)
            {
                if (!_running) yield break;

                int enemyCount = balance.waveEnemyCounts[waveIndex];
                _waveRemaining = enemyCount;
                GameEvents.RaiseWaveStarted(waveIndex + 1, waveTotal);

                yield return spawner.SpawnWave(enemyCount);

                while (_waveRemaining > 0 && _running) yield return null;
            }

            if (_running) GameEvents.RaiseRoomCleared();
        }

        private void HandleEnemyKilled(EnemyHealth enemy)
        {
            if (_waveRemaining > 0) _waveRemaining--;
        }

        private void HandlePlayerDead()
        {
            _running = false;
        }
    }
}
