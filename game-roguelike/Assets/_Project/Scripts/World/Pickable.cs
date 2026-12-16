using UnityEngine;

namespace Rogue.Gameplay
{
    /// <summary>
    /// 灵晶掉落物：玩家进入拾取半径后磁吸飞向玩家，贴身时结算并回池。
    /// </summary>
    [DisallowMultipleComponent]
    public class Pickable : MonoBehaviour
    {
        private float _pickupRadius;
        private float _collectDistance;
        private float _magnetSpeed;
        private int _value;
        private bool _collected;

        private void OnEnable()
        {
            GameBalance balance = GameManager.Balance;
            _pickupRadius = balance.pickupRadius;
            _collectDistance = balance.pickupCollectDistance;
            _magnetSpeed = balance.pickupMagnetSpeed;
            _value = balance.crystalPerKill;
            _collected = false;
        }

        private void Update()
        {
            if (_collected) return;

            PlayerController player = PlayerController.Instance;
            if (player == null || player.IsDead) return;

            Vector3 delta = player.transform.position - transform.position;
            delta.y = 0f;
            float distance = delta.magnitude;
            if (distance > _pickupRadius) return;

            transform.position += delta.normalized * (_magnetSpeed * Time.deltaTime);

            if (distance <= _collectDistance)
            {
                _collected = true;
                RunManager.Instance.AddCrystals(_value);
                ObjectPool.Instance.Release(gameObject);
            }
        }
    }
}
