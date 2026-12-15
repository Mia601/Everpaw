-- Everpaw · 媒体 Bucket 支持视频
-- 对应 PRD 02「多媒体管理：照片上传、视频基础支持」（P0）。
-- 只放宽 Bucket 的 MIME 与体积上限；Bucket 仍为私有，浏览器不能直读，
-- 访问一律由服务端签发短时 URL。

begin;

update storage.buckets
set allowed_mime_types = array[
      'image/jpeg',
      'image/png',
      'image/webp',
      'video/mp4',
      'video/quicktime',
      'video/webm'
    ],
    file_size_limit = 52428800
where id = 'pet-media';

commit;
