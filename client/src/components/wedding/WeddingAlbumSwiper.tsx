// client/src/components/wedding/WeddingAlbumSwiper.tsx
import React, { useState } from 'react';
import { Swiper, SwiperSlide } from 'swiper/react';
import { EffectCoverflow, Pagination, Navigation, Autoplay } from 'swiper/modules';
import { Heart, Plus, Image as ImageIcon, ThumbsUp } from 'lucide-react';
import { weddingApi, type PhotoItem } from '../../services/weddingApi';
import toast from 'react-hot-toast';

// Import Swiper styles
import 'swiper/css';
import 'swiper/css/effect-coverflow';
import 'swiper/css/pagination';
import 'swiper/css/navigation';

interface Props {
  weddingId: string;
  photos: PhotoItem[];
  onPhotosUpdated?: (photos: PhotoItem[]) => void;
}

export const WeddingAlbumSwiper: React.FC<Props> = ({ weddingId, photos: initialPhotos, onPhotosUpdated }) => {
  const [photos, setPhotos] = useState<PhotoItem[]>(initialPhotos || []);
  const [showAddModal, setShowAddModal] = useState(false);
  const [newPhotoUrl, setNewPhotoUrl] = useState('');
  const [newCaption, setNewCaption] = useState('');
  const [isLiking, setIsLiking] = useState<Record<number, boolean>>({});

  const handleLike = async (index: number) => {
    if (isLiking[index]) return;
    setIsLiking(prev => ({ ...prev, [index]: true }));

    const res = await weddingApi.likePhoto(weddingId, index);
    if (res.success && res.likes !== undefined) {
      const updated = [...photos];
      if (updated[index]) {
        updated[index].likes = res.likes;
        setPhotos(updated);
        if (onPhotosUpdated) onPhotosUpdated(updated);
      }
      toast.success('感谢赞赏甜蜜瞬间！❤️');
    }
    setIsLiking(prev => ({ ...prev, [index]: false }));
  };

  const handleAddPhoto = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPhotoUrl.trim()) {
      toast.error('请输入有效照片链接');
      return;
    }

    const res = await weddingApi.addPhoto(weddingId, newPhotoUrl.trim(), newCaption.trim());
    if (res.success && res.photos) {
      setPhotos(res.photos);
      if (onPhotosUpdated) onPhotosUpdated(res.photos);
      setShowAddModal(false);
      setNewPhotoUrl('');
      setNewCaption('');
      toast.success('上传甜蜜瞬间成功！');
    } else {
      toast.error('添加照片失败，请稍后重试');
    }
  };

  return (
    <div className="w-full relative flex flex-col items-center py-4">
      <div className="w-full flex items-center justify-between px-4 mb-4">
        <h3 className="text-lg font-bold text-pink-300 flex items-center gap-2">
          <Heart className="w-5 h-5 text-pink-500 fill-pink-500 animate-pulse" />
          甜蜜回忆纪念册
        </h3>
        <button
          onClick={() => setShowAddModal(true)}
          className="px-3 py-1.5 text-xs font-semibold rounded-full bg-gradient-to-r from-pink-500 to-rose-500 text-white flex items-center gap-1 shadow-md hover:scale-105 active:scale-95 transition-transform"
        >
          <Plus className="w-3.5 h-3.5" />
          上榜甜蜜瞬间
        </button>
      </div>

      {photos.length === 0 ? (
        <div className="py-12 flex flex-col items-center justify-center text-slate-400">
          <ImageIcon className="w-12 h-12 text-pink-400/50 mb-2" />
          <p className="text-sm">暂无相片，快上传新人的第一张婚纱照吧！</p>
        </div>
      ) : (
        <div className="w-full max-w-2xl px-2">
          <Swiper
            effect={'coverflow'}
            grabCursor={true}
            centeredSlides={true}
            slidesPerView={'auto'}
            coverflowEffect={{
              rotate: 30,
              stretch: 0,
              depth: 100,
              modifier: 1,
              slideShadows: true,
            }}
            autoplay={{
              delay: 3500,
              disableOnInteraction: false,
            }}
            pagination={{ clickable: true }}
            modules={[EffectCoverflow, Pagination, Navigation, Autoplay]}
            className="w-full py-6"
          >
            {photos.map((item, idx) => (
              <SwiperSlide key={idx} className="w-[280px] sm:w-[320px] md:w-[380px] rounded-2xl overflow-hidden shadow-2xl bg-slate-900/80 border border-pink-500/30 backdrop-blur-md">
                <div className="relative aspect-[4/3] w-full overflow-hidden bg-black/40">
                  <img
                    src={item.url}
                    alt={item.caption || '婚礼照片'}
                    className="w-full h-full object-cover transition-transform duration-500 hover:scale-105"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent" />
                  
                  <div className="absolute bottom-3 left-3 right-3 flex items-center justify-between text-white">
                    <p className="text-xs sm:text-sm font-medium line-clamp-1 drop-shadow-md">
                      {item.caption || '永恒印记'}
                    </p>
                    <button
                      onClick={() => handleLike(idx)}
                      disabled={isLiking[idx]}
                      className="flex items-center gap-1 px-2.5 py-1 text-xs rounded-full bg-pink-500/80 hover:bg-pink-500 active:scale-95 transition-all shadow-md backdrop-blur-sm"
                    >
                      <ThumbsUp className="w-3.5 h-3.5 fill-white" />
                      <span>{item.likes || 0}</span>
                    </button>
                  </div>
                </div>
              </SwiperSlide>
            ))}
          </Swiper>
        </div>
      )}

      {/* 上传照片模态框 */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm animate-fadeIn">
          <div className="w-full max-w-md bg-slate-900 border border-pink-500/40 rounded-2xl p-6 shadow-2xl text-white">
            <h4 className="text-lg font-bold text-pink-400 mb-4 flex items-center gap-2">
              <Plus className="w-5 h-5" />
              分享照片到婚礼相册
            </h4>
            <form onSubmit={handleAddPhoto} className="space-y-4">
              <div>
                <label className="block text-xs text-slate-300 mb-1">图片 URL 链接</label>
                <input
                  type="url"
                  placeholder="https://example.com/photo.jpg"
                  value={newPhotoUrl}
                  onChange={e => setNewPhotoUrl(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg bg-slate-800 border border-slate-700 text-white focus:outline-none focus:border-pink-500"
                  required
                />
              </div>

              <div>
                <label className="block text-xs text-slate-300 mb-1">甜蜜寄语 / 照片说明</label>
                <input
                  type="text"
                  placeholder="如：执子之手，与子偕老"
                  value={newCaption}
                  onChange={e => setNewCaption(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg bg-slate-800 border border-slate-700 text-white focus:outline-none focus:border-pink-500"
                  maxLength={50}
                />
              </div>

              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="px-4 py-2 text-xs font-medium rounded-lg bg-slate-800 text-slate-300 hover:bg-slate-700"
                >
                  取消
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-semibold rounded-lg bg-gradient-to-r from-pink-500 to-rose-500 text-white shadow-lg hover:brightness-110 active:scale-95"
                >
                  确认发布
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
