using System.Collections.Generic;
using UnityEngine;

namespace Rogue.Gameplay
{
    /// <summary>
    /// 按 Prefab 分类的通用对象池，覆盖弹丸 / 灵晶 / 敌人 / 伤害数字四类高频实体。
    /// 图腾属于低频实体，直接 Instantiate / Destroy，不入池。
    /// </summary>
    [DisallowMultipleComponent]
    public class ObjectPool : MonoBehaviour
    {
        public static ObjectPool Instance { get; private set; }

        [SerializeField] private Transform poolRoot;

        private readonly Dictionary<GameObject, Queue<GameObject>> _pools = new();
        private readonly Dictionary<GameObject, GameObject> _prefabByInstance = new();

        private void Awake()
        {
            Instance = this;
            if (poolRoot == null)
            {
                poolRoot = new GameObject("PooledObjects").transform;
                poolRoot.SetParent(transform, false);
            }
        }

        private void OnDestroy()
        {
            if (Instance == this) Instance = null;
        }

        /// <summary>取一个实例：池内有则复用，否则实例化。返回时已激活并摆到指定位置。</summary>
        public GameObject Get(GameObject prefab, Vector3 position, Quaternion rotation)
        {
            Queue<GameObject> queue = _pools.TryGetValue(prefab, out var existing) ? existing : null;
            GameObject instance = queue != null && queue.Count > 0 ? queue.Dequeue() : Create(prefab);

            instance.transform.SetPositionAndRotation(position, rotation);
            instance.SetActive(true);
            return instance;
        }

        /// <summary>归还实例：失活并挂回池根节点，等待下次复用。</summary>
        public void Release(GameObject instance)
        {
            if (!_prefabByInstance.TryGetValue(instance, out var prefab))
            {
                GameLog.Warn("ObjectPool", $"归还的对象不属于任何池，直接销毁：{instance.name}");
                Destroy(instance);
                return;
            }

            instance.SetActive(false);
            instance.transform.SetParent(poolRoot, false);
            if (!_pools.TryGetValue(prefab, out var queue))
            {
                queue = new Queue<GameObject>();
                _pools[prefab] = queue;
            }

            queue.Enqueue(instance);
        }

        private GameObject Create(GameObject prefab)
        {
            GameObject instance = Instantiate(prefab, poolRoot);
            _prefabByInstance[instance] = prefab;
            if (!_pools.TryGetValue(prefab, out var queue))
            {
                queue = new Queue<GameObject>();
                _pools[prefab] = queue;
            }

            return instance;
        }
    }
}
