using NUnit.Framework;
using Rogue.Gameplay;

namespace Rogue.GameplayTests
{
    /// <summary>灵晶钱包纯逻辑测试：加减、上限钳制、扣费失败不改变余额。</summary>
    public class CrystalWalletTests
    {
        [Test]
        public void Constructor_ClampsStartIntoRange()
        {
            var wallet = new CrystalWallet(-5, 10);
            Assert.AreEqual(0, wallet.Current);

            var overflow = new CrystalWallet(20, 10);
            Assert.AreEqual(10, overflow.Current);
            Assert.AreEqual(10, overflow.Max);
        }

        [Test]
        public void Add_ClampsToMax()
        {
            var wallet = new CrystalWallet(3, 10);

            wallet.Add(3);
            Assert.AreEqual(6, wallet.Current);

            wallet.Add(100);
            Assert.AreEqual(10, wallet.Current);
        }

        [Test]
        public void Add_NegativeAmount_DoesNothing()
        {
            var wallet = new CrystalWallet(5, 10);
            wallet.Add(-3);
            Assert.AreEqual(5, wallet.Current);
        }

        [Test]
        public void TrySpend_FailsWhenInsufficient()
        {
            var wallet = new CrystalWallet(3, 10);

            Assert.IsFalse(wallet.TrySpend(4));
            Assert.AreEqual(3, wallet.Current);
        }

        [Test]
        public void TrySpend_DeductsWhenEnough()
        {
            var wallet = new CrystalWallet(3, 10);

            Assert.IsTrue(wallet.TrySpend(2));
            Assert.AreEqual(1, wallet.Current);
            Assert.IsFalse(wallet.CanAfford(2));
        }
    }
}
