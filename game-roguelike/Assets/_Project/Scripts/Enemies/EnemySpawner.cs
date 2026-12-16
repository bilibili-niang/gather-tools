using System.Collections;
using UnityEngine;

namespace Rogue.Gameplay
{
    /// <summary>
    /// 按波次在刷新点生成敌人，走对象池复用。
    /// 场景未配置刷新点时退回场地四边随机落点，保证空场景也能跑通闭环。
    /// </summary>
    [DisallowMultipleComponent]
    public class EnemySpawner : MonoBehaviour
    {
        [SerializeField] private GameObject rusherPrefab;
        [SerializeField] private Transform[] spawnPoints;

        private void Start()
        {
            if (rusherPrefab == null) GameLog.Error("EnemySpawner", "未指定 rusherPrefab");
        }

        /// <summary>按固定间隔生成一整波敌人，生成完毕后协程结束。</summary>
        public IEnumerator SpawnWave(int count)
        {
            if (rusherPrefab == null) yield break;

            GameBalance balance = GameManager.Balance;
            for (int i = 0; i < count; i++)
            {
                SpawnOne();
                yield return new WaitForSeconds(balance.spawnInterval);
            }
        }

        private void SpawnOne()
        {
            Vector3 position = PickSpawnPosition();
            ObjectPool.Instance.Get(rusherPrefab, position, Quaternion.identity);
        }

        private Vector3 PickSpawnPosition()
        {
            if (spawnPoints != null && spawnPoints.Length > 0)
            {
                Transform point = spawnPoints[Random.Range(0, spawnPoints.Length)];
                return new Vector3(point.position.x, 0f, point.position.z);
            }

            float half = GameManager.Balance.arenaHalfSize;
            float along = Random.Range(-half, half);
            switch (Random.Range(0, 4))
            {
                case 0: return new Vector3(along, 0f, half);
                case 1: return new Vector3(along, 0f, -half);
                case 2: return new Vector3(half, 0f, along);
                default: return new Vector3(-half, 0f, along);
            }
        }
    }
}
