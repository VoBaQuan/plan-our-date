import { Fragment } from 'react';
import { MotionConfig, motion, type Variants } from 'framer-motion';
import { useLanguage } from '../../common/context/LanguageContext';

const NAME = 'Khánh Linh';

const container: Variants = {
  hidden: { opacity: 0, y: 30 },
  show: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.7, ease: [0.22, 1, 0.36, 1], when: 'beforeChildren', staggerChildren: 0.18 },
  },
};

const line: Variants = {
  hidden: { opacity: 0, y: 14 },
  show: { opacity: 1, y: 0, transition: { duration: 0.6, ease: 'easeOut' } },
};

/** Tô nổi tên người nhận trong đoạn văn. */
const highlightName = (text: string) =>
  text.split(NAME).map((part, i, all) => (
    <Fragment key={i}>
      {part}
      {i < all.length - 1 && <span className="letter-name">{NAME}</span>}
    </Fragment>
  ));

/** Lá thư ở đầu trang gallery. Các đoạn lần lượt hiện ra khi cuộn tới. */
const LoveLetter = () => {
  const { t } = useLanguage();
  const { greeting, paragraphs, signature } = t.letter;

  return (
    // reducedMotion="user": tắt hiệu ứng nếu người xem bật "giảm chuyển động" trong hệ điều hành
    <MotionConfig reducedMotion="user">
      <motion.article
        className="love-letter"
        variants={container}
        initial="hidden"
        whileInView="show"
        viewport={{ once: true, amount: 0.15 }}
      >
        <span className="letter-heart letter-heart-left" aria-hidden="true">
          ♥
        </span>
        <span className="letter-heart letter-heart-right" aria-hidden="true">
          ♥
        </span>

        <motion.h2 className="letter-greeting" variants={line}>
          {greeting}
        </motion.h2>

        {paragraphs.map((text) => (
          <motion.p key={text} className="letter-paragraph" variants={line}>
            {highlightName(text)}
          </motion.p>
        ))}

        <motion.div className="letter-signature" variants={line}>
          <span className="letter-signature-line" aria-hidden="true" />
          <span>{signature}</span>
          <span className="letter-signature-heart" aria-hidden="true">
            ❤
          </span>
        </motion.div>
      </motion.article>
    </MotionConfig>
  );
};

export default LoveLetter;
