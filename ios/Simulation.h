#include <stdint.h>
#include <stddef.h>
// Consumes the caller's buffer synchronously. Nonzero on success.
int32_t airplane_sim(uint32_t operation, double *words, size_t count);

static inline int32_t airplane_engine(double *words, size_t count) {
    return airplane_sim(1, words, count);
}

// Produce a 640 x 480 GDU display list. Returns the written word count or
// zero for invalid data or insufficient space. The host owns both buffers.
size_t airplane_gdu(uint32_t mfd, const uint8_t *json, size_t bytes,
                    uint32_t *output, size_t capacity);
